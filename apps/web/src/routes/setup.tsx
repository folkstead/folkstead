import { Link, useRouter } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { accountSetupSchema, accountSetupStepSchema, communitySetupSchema, communitySetupStepSchema } from "@folkstead/contracts/setup";
import { Button, InlineError, PageHeader, SectionHeading } from "@folkstead/ui/controls";
import { DiscardChangesDialog, UnsavedChangesGuard } from "@folkstead/ui/unsaved-changes";
import { Tray } from "@folkstead/ui/tray";
import { accessDenied, api, ApiError, jsonPost, routeResourceError, useAction } from "#platform/web";
import { browserPushAvailability } from "../notifications/browser-push";
import { SetupEditor } from "../setup/setup-editors";
import type { EditorActions } from "../setup/setup-editors";
import {
  isOwnerStep, nextSetupStep, ownerProgress, readProgress, reconcileOrder, saveProgress, setupProgressKey, stepStatus, walkStatus,
} from "../setup/setup-progress";
import type { OwnerSetupStep, Setup, SetupProgress, WalkStepId } from "../setup/setup-progress";
import { clearSetupInvitation } from "#invitations/web";
import { accountSetupPath, communitySetupPath, loadAccountSetupState, loadCommunitySetup } from "../setup/setup-state";

async function readSetup(communityId?: string, signal = new AbortController().signal): Promise<Setup> {
  const [account, community] = await Promise.all([
    loadAccountSetupState(signal), communityId ? loadCommunitySetup(communityId, signal) : null,
  ]);
  return { account, community };
}

export function loadAccountSetup(signal: AbortSignal) {
  return readSetup(undefined, signal).catch(routeResourceError);
}

export function loadSetup(communityId: string, signal: AbortSignal) {
  return readSetup(communityId, signal).catch(routeResourceError);
}

const copy: Record<WalkStepId, { title: string; unfinished: string }> = {
  invite: { title: "Invite People", unfinished: "" },
  plan: { title: "Plan your first meetup", unfinished: "" },
  "profile-basics": { title: "Profile Photo", unfinished: "Add and save a photo, or skip this step." },
  "profile-fields": { title: "Profile Details", unfinished: "Save at least one profile detail, or skip this step." },
  "usual-times": { title: "Usual Times", unfinished: "Choose at least one time, or skip this step." },
  notifications: { title: "Notifications", unfinished: "Save your notification choices, or skip this step." },
  recovery: { title: "Account Recovery", unfinished: "Verify an email address or add a passkey, or skip this step." },
};

async function skipStep(setup: Setup, communityId: string | undefined, step: WalkStepId, deviceSupported: boolean) {
  const memberStep = communitySetupStepSchema.safeParse(step);
  const accountStep = accountSetupStepSchema.safeParse(step);
  // Check each checklist independently. A retry after a partial save only writes what is still open.
  if (communityId && memberStep.success && !setup.community?.complete &&
    setup.community?.steps.some(({ id, status }) => id === step && status === "open")) {
    await api(communitySetupPath(communityId) + "/skip", communitySetupSchema, jsonPost({
      step: memberStep.data, sequence: setup.community.sequence,
    }));
  }
  if (accountStep.success && !setup.account.complete && (step !== "notifications" || deviceSupported) &&
    setup.account.steps.some(({ id, status }) => id === step && status === "open")) {
    await api(accountSetupPath + "/skip", accountSetupSchema, jsonPost({ step: accountStep.data }));
  }
}

export function SetupPage({ accountId, community = null, initial }: {
  accountId: string;
  community?: Community | null;
  initial: Setup;
}) {
  const progressKey = setupProgressKey(accountId, community?.id, initial.community);
  return <WalkThrough key={progressKey} accountId={accountId} progressKey={progressKey} community={community} initial={initial} />;
}

/** The owner's steps belong to the owner's first setup, never to a member's or to a repeat an admin asked for. */
function ownsFirstSetup(community: Community, { community: setup }: Setup) {
  return community.membership.role === "owner" && setup?.complete === false && !setup.repeat;
}

/** Creating a community opens its setup with a note of it, which starts the owner's steps once. */
function startingProgress(progressKey: string, community: Community | null, initial: Setup, created: string | undefined) {
  const stored = readProgress(progressKey);
  if (!community || created !== community.id || !ownsFirstSetup(community, initial) || stored.order.includes("invite")) return stored;
  return ownerProgress(hasFeature(community, "meetups"));
}

function WalkThrough({ accountId, progressKey, community, initial }: {
  accountId: string; progressKey: string; community: Community | null; initial: Setup;
}) {
  const router = useRouter();
  const [setup, setSetup] = useState(initial);
  const [stored, setProgress] = useState(() => startingProgress(progressKey, community, initial, router.state.location.state.createdCommunity));
  const [skipping, setSkipping] = useState(false);
  const action = useAction();
  const browserAvailability = browserPushAvailability();
  const deviceSupported = browserAvailability === "available" || browserAvailability === "blocked";
  const communityId = community?.id;
  const meetups = !!community && hasFeature(community, "meetups");
  const owner = community?.membership.role === "owner" && !setup.community?.repeat;
  const offered = useMemo(() => new Set<OwnerSetupStep>(owner ? meetups ? ["invite", "plan"] : ["invite"] : []), [owner, meetups]);
  const progress = useMemo(() => reconcileOrder(setup, stored, deviceSupported, offered), [setup, stored, deviceSupported, offered]);
  const step = nextSetupStep(setup, progress, deviceSupported);
  const intro = !!community && !!step && !!progress.intro && ownsFirstSetup(community, setup);
  const title = intro ? community.name + " is ready." : step ? copy[step].title : "You’re all set.";
  const group = community ? "Community Setup" : "Account Setup";
  const complete = setup.account.complete && setup.community?.complete !== false;
  const scope = setup.community?.sequence;
  const page = useRef<HTMLDivElement>(null);
  const screen = intro ? "intro" : step;
  const previousStep = useRef(screen);

  useEffect(() => {
    saveProgress(progressKey, { ...progress, active: !complete });
  }, [progressKey, progress, complete]);

  // Once community setup is finished, however that happened, the owner's link has no step left to show it.
  const communityDone = setup.community?.complete === true;
  useEffect(() => {
    if (communityId && communityDone) clearSetupInvitation(accountId, communityId);
  }, [accountId, communityId, communityDone]);

  useLayoutEffect(() => {
    if (previousStep.current === screen) return;
    previousStep.current = screen;
    page.current?.querySelector("h1")?.focus();
    window.scrollTo(0, 0);
  }, [screen]);

  function sameSequence(latest: Setup) {
    return latest.community?.sequence?.membershipId === scope?.membershipId &&
      (latest.community?.sequence?.repeatId ?? null) === (scope?.repeatId ?? null);
  }

  async function finish(latest: Setup) {
    const communityResult = communityId && latest.community?.complete === false
      ? await api(communitySetupPath(communityId) + "/complete", communitySetupSchema, jsonPost({ sequence: latest.community.sequence }))
      : latest.community;
    const account = latest.account.complete ? latest.account
      : await api(accountSetupPath + "/complete", accountSetupSchema, { method: "POST" });
    return { account, community: communityResult };
  }

  function advance(skip = false, requiredProfileFields = false) {
    void action.run(async (isCurrent) => {
      setSkipping(skip);
      try {
        let latest = await readSetup(communityId);
        if (!isCurrent()) return;
        if (!sameSequence(latest)) {
          await router.invalidate();
          return;
        }
        let nextProgress: SetupProgress = progress;
        if (step && isOwnerStep(step)) {
          if (step === "invite" && community) clearSetupInvitation(accountId, community.id);
          nextProgress = { ...progress, reviewed: { ...progress.reviewed, [step]: skip ? "skipped" : "done" } };
        } else if (step) {
          if (skip) {
            await skipStep(latest, communityId, step, deviceSupported);
            if (!isCurrent()) return;
            latest = await readSetup(communityId);
            if (!isCurrent()) return;
            if (!sameSequence(latest)) {
              await router.invalidate();
              return;
            }
          }
          const status = stepStatus(latest, step, deviceSupported);
          if (status === "open") {
            action.setStatus({
              message: step === "profile-fields" && requiredProfileFields
                ? "Save the required details above, or skip this step."
                : copy[step].unfinished,
              fields: {},
            });
            return;
          }
          if (latest.community?.repeat && status !== undefined) {
            nextProgress = { ...progress, reviewed: { ...progress.reviewed, [step]: skip ? "skipped" : status } };
          }
        }
        nextProgress = reconcileOrder(latest, nextProgress, deviceSupported, offered);
        setProgress(nextProgress);
        setSetup(latest);
        if (nextSetupStep(latest, nextProgress, deviceSupported)) return;
        const finished = await finish(latest);
        if (isCurrent()) setSetup(finished);
      } catch (error) {
        if (isCurrent() && (accessDenied(error) || (error instanceof ApiError && error.status === 409))) {
          await router.invalidate();
        }
        throw error;
      }
    }, "We couldn’t confirm your progress. Try again.");
  }

  const leave = (label: string) => community
    ? <Link to="/c/$slug/home" params={{ slug: community.slug }}>{label}</Link>
    : <Link to="/communities">{label}</Link>;
  const parent = community ? "Home" : "Your Communities";

  return <div className="account-page setup-walk-through" ref={page}>
    <PageHeader plain eyebrow={intro ? "Community created" : group} title={title} back={{ label: parent, link: leave(parent) }} />
    {intro ? <OwnerIntro community={community} meetups={meetups}
      later={leave("Do this later")} onStart={() => setProgress({ ...progress, intro: false })} />
    : step ? <>
      <div className="setup-progress stack-tight">
        <p className="hint">Step {progress.order.indexOf(step) + 1} of {progress.order.length}
          {community && <span className="setup-community">{community.name}</span>}
        </p>
        <progress aria-label="Setup progress" value={progress.order.indexOf(step) + 1} max={progress.order.length} />
      </div>
      {setup.community?.repeat && <p>An admin asked you to go through setup again. Skip anything that’s still right.</p>}
      <fieldset className="stack setup-editor" disabled={action.pending} key={step}>
        <SetupEditor step={step} accountId={accountId} community={community} onSaved={() => advance()}
          onAccessDenied={async () => { await router.invalidate(); }}
          actions={(editor) => <StepActions {...editor} saving={action.pending && !skipping} skipping={action.pending && skipping}
            error={action.status.message} onContinue={() => advance(false, editor.requiredProfileFields)} onSkip={() => advance(true)}
            later={leave("Do this later")} />} />
      </fieldset>
    </> : <div className="stack">
      <p>You can change any of this later.</p>
      {progress.order.length > 0 && <ul className="item-rows setup-summary panel">
        {progress.order.flatMap((id) => {
          const status = progress.reviewed[id] ?? walkStatus(setup, progress, id, deviceSupported);
          return status === "done" || status === "skipped"
            ? [<li className="setup-step-title" key={id}><span>{copy[id].title}</span><span className="hint">{status === "done" ? "Done" : "Skipped"}</span></li>]
            : [];
        })}
      </ul>}
      <Tray label="Finish setup">
        <InlineError>{action.status.message}</InlineError>
        {complete ? <Button asChild>{leave(community ? "Go to Home" : "Go to Your Communities")}</Button>
          : <Button pending={action.pending} onClick={() => advance()}>Finish setup</Button>}
      </Tray>
    </div>}
  </div>;
}

function OwnerIntro({ community, meetups, later, onStart }: {
  community: Community; meetups: boolean; later: ReactNode; onStart: () => void;
}) {
  return <div className="stack">
    <section className="panel stack-tight" aria-labelledby="setup-purpose">
      <SectionHeading><h2 id="setup-purpose">What Brings You Together?</h2></SectionHeading>
      <p className="reading-text wrap-anywhere">{community.purpose}</p>
      <p className="hint">{meetups ? "You can set up a regular meetup next. Nothing is scheduled yet." : "Meetups are off in this community."}</p>
    </section>
    <section className="stack-tight" aria-labelledby="setup-next">
      <SectionHeading><h2 id="setup-next">Next Steps</h2></SectionHeading>
      <ul className="item-rows panel">
        <li>Invite people</li>
        {meetups && <li>Plan your first meetup</li>}
        <li>Set up your profile</li>
      </ul>
    </section>
    <Tray label="Start setup" className="setup-actions">
      <div className="row">
        <Button type="button" onClick={onStart}>Get started</Button>
        <Button asChild variant="quiet">{later}</Button>
      </div>
    </Tray>
  </div>;
}

function StepActions({ pending, waitingForEditor, blocked, dirty, submit, guardChanges, primary, ready, saving, skipping, error, later, onContinue, onSkip }: EditorActions & {
  saving: boolean;
  skipping: boolean;
  error: string;
  later: ReactNode;
  onContinue: () => void;
  onSkip: () => void;
}) {
  const [confirmSkip, setConfirmSkip] = useState(false);
  const busy = !!pending || saving || skipping;
  return <>
    {guardChanges && <UnsavedChangesGuard when={!!dirty || !!pending} />}
    <DiscardChangesDialog open={confirmSkip} title="Skip this step?" onKeep={() => setConfirmSkip(false)}
      onDiscard={() => { setConfirmSkip(false); onSkip(); }}>Any unsaved changes on this step will be lost.</DiscardChangesDialog>
    <Tray label="Setup actions" className="setup-actions">
      <InlineError>{error}</InlineError>
      {guardChanges && dirty && <p className="hint">Save your changes above to continue.</p>}
      <div className="row">
        {primary ?? <Button type={submit ? "submit" : "button"} variant={ready === "secondary" ? "secondary" : "primary"}
          pending={saving || (!!pending && !!submit)} disabled={busy || waitingForEditor || blocked || (guardChanges && dirty)}
          onClick={submit ? undefined : onContinue}>{ready ? "Continue" : "Save and continue"}</Button>}
        {!ready && <Button type="button" variant="quiet" disabled={busy} pending={skipping} onClick={() => {
          if (dirty) setConfirmSkip(true);
          else onSkip();
        }}>Skip</Button>}
        {busy ? <Button type="button" variant="quiet" disabled>Do this later</Button> : <Button asChild variant="quiet">{later}</Button>}
      </div>
    </Tray>
  </>;
}
