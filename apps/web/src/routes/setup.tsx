import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useContext, useRef, useState } from "react";
import type { Community } from "@folkstead/contracts/community";
import { accountSetupSchema, accountSetupSteps, communitySetupSchema } from "@folkstead/contracts/setup";
import type { AccountSetup, AccountSetupStep, CommunitySetup, SetupStepId, SetupStepStatus } from "@folkstead/contracts/setup";
import { Button, Chip, InlineError, PageHeader } from "@folkstead/ui/controls";
import { AccountSettingsLink, accessDenied, api, jsonPost, NoticeContext, routeResourceError, useAction } from "#platform/web";
import { accountSetupPath, communitySetupPath, loadCommunitySetup } from "../setup/setup-state";

/*
 * Guided setup. Each step links to the page that already saves it, so this page only lists what is left, skips a step,
 * and finishes. The router downloads this module when a member opens setup.
 */

interface Setup {
  account: AccountSetup;
  /** Null on the account's own page. */
  community: CommunitySetup | null;
}

const loadAccount = (signal: AbortSignal) => api(accountSetupPath, accountSetupSchema, { signal, cache: "no-store" });

export async function loadAccountSetup(signal: AbortSignal): Promise<Setup> {
  return { account: await loadAccount(signal).catch(routeResourceError), community: null };
}

export async function loadSetup(communityId: string, signal: AbortSignal): Promise<Setup> {
  const [account, community] = await Promise.all([loadAccount(signal), loadCommunitySetup(communityId, signal)]).catch(routeResourceError);
  return { account, community };
}

const copy: Record<SetupStepId, { title: string; description: string; action: string }> = {
  "profile-basics": { title: "Profile Photo", description: "Help people here recognize you.", action: "Add a photo" },
  "profile-fields": { title: "Profile Details", description: "Share what you’d like this community to know about you.", action: "Edit profile" },
  "usual-times": { title: "Usual Times", description: "Tell organizers when you’re usually free. These times apply in every community you belong to.", action: "Set usual times" },
  notifications: { title: "Notifications", description: "Choose which alerts reach you on this device.", action: "Choose notifications" },
  recovery: { title: "Account Recovery", description: "Add a verified email or a passkey so you can always get back in.", action: "Open sign-in methods" },
};

/** A new member's unfinished account steps join the community's list, each step once. */
function mergedSteps({ account, community }: Setup): { id: SetupStepId; status: SetupStepStatus }[] {
  if (community === null) return account.steps;
  if (account.complete) return community.steps;
  const listed = new Set<SetupStepId>(community.steps.map(({ id }) => id));
  return [...community.steps, ...account.steps.filter(({ id }) => !listed.has(id))];
}

const isAccountStep = (id: SetupStepId): id is AccountSetupStep => accountSetupSteps.some((step) => step === id);

export function SetupPage({ community = null, initial }: { community?: Community | null; initial: Setup }) {
  const [setup, setSetup] = useState(initial);
  const [skipping, setSkipping] = useState<SetupStepId>();
  const action = useAction();
  const navigate = useNavigate();
  const router = useRouter();
  const setNotice = useContext(NoticeContext);
  const stepLinks = useRef(new Map<SetupStepId, HTMLAnchorElement>());
  const slug = community?.slug ?? null;
  const steps = mergedSteps(setup);
  const next = steps.find(({ status }) => status === "open")?.id;
  const complete = setup.account.complete && setup.community?.complete !== false;

  /** Sends the same request to each checklist that has the step, or to both when finishing. A retry is safe. */
  async function send(endpoint: "skip" | "complete", step?: SetupStepId): Promise<Setup> {
    const body = step === undefined ? { method: "POST" } : jsonPost({ step });
    const inAccount = !setup.account.complete && (step === undefined || (isAccountStep(step) && setup.account.steps.some(({ id }) => id === step)));
    const inCommunity = community !== null && (step === undefined || setup.community?.steps.some(({ id }) => id === step));
    return {
      account: inAccount ? await api(`${accountSetupPath}/${endpoint}`, accountSetupSchema, body) : setup.account,
      community: inCommunity ? await api(`${communitySetupPath(community.id)}/${endpoint}`, communitySetupSchema, body) : setup.community,
    };
  }

  function run(work: (isCurrent: () => boolean) => Promise<void>, step?: SetupStepId) {
    void action.run(async (isCurrent) => {
      setSkipping(step);
      try {
        await work(isCurrent);
      } catch (error) {
        if (isCurrent() && accessDenied(error)) await router.invalidate();
        throw error;
      }
    }, "We couldn’t save that. Try again.");
  }

  function skip(step: SetupStepId, control: HTMLButtonElement) {
    run(async (isCurrent) => {
      const saved = await send("skip", step);
      if (!isCurrent()) return;
      const hadFocus = document.activeElement === control || document.activeElement === document.body;
      setSetup(saved);
      // The Skip button goes away, so the step's own link takes its focus.
      if (hadFocus) stepLinks.current.get(step)?.focus({ preventScroll: true });
    }, step);
  }

  function finish() {
    run(async (isCurrent) => {
      await send("complete");
      if (!isCurrent()) return;
      setNotice("Setup finished.");
      if (slug === null) await navigate({ to: "/communities" });
      else await navigate({ to: "/c/$slug/home", params: { slug } });
    });
  }

  function stepLink(id: SetupStepId) {
    const shared = {
      state: { setupReturn: { slug } },
      ref: (link: HTMLAnchorElement | null) => {
        if (link) stepLinks.current.set(id, link);
        else stepLinks.current.delete(id);
      },
      children: copy[id].action,
    };
    if (id === "usual-times") return <AccountSettingsLink to="/account/usual-times" {...shared} />;
    if (id === "notifications") return <AccountSettingsLink to="/account/notifications" {...shared} />;
    if (id === "recovery" || slug === null) return <Link to="/account/sign-in" {...shared} />;
    return <Link to="/c/$slug/profile" params={{ slug }} {...shared} />;
  }

  const leave = (label: string) => slug === null
    ? <Link to="/communities">{label}</Link>
    : <Link to="/c/$slug/home" params={{ slug }}>{label}</Link>;
  const description = complete ? "You’re all set. You can change any of this later."
    : setup.community?.repeat ? "An admin asked you to go through setup again. Skip anything that’s still right."
      : community === null ? "Set up what every community shares. Skip anything you’d rather do later."
        : "Settle in at your own pace. Skip anything you’d rather do later.";

  return <div className="account-page">
    <PageHeader plain eyebrow={community?.name} title={community ? "Community Setup" : "Account Setup"}
      back={slug === null ? { label: "Your Communities", link: <Link to="/communities" /> } : { label: "Home", link: <Link to="/c/$slug/home" params={{ slug }} /> }}>{description}</PageHeader>
    <div className="stack">
      <section className="wrap-anywhere" aria-label="Setup steps" aria-busy={action.pending}>
        <ol className="item-rows setup-steps">
          {steps.map(({ id, status }) => <li key={id} className="stack-tight">
            <div className="setup-step-title">
              <h2 className="item-title">{copy[id].title}</h2>
              {status !== "open" && <Chip {...(status === "done" ? { tone: "success" } : {})}>{status === "done" ? "Done" : "Skipped"}</Chip>}
            </div>
            <p className="hint">{copy[id].description}</p>
            <div className="row">
              <Button asChild variant={id === next ? "primary" : status === "open" ? "secondary" : "quiet"}>{stepLink(id)}</Button>
              {status === "open" && <Button type="button" variant="quiet" aria-label={`Skip ${copy[id].title}`} disabled={action.pending}
                pending={action.pending && skipping === id} onClick={(event) => skip(id, event.currentTarget)}>Skip</Button>}
            </div>
          </li>)}
        </ol>
      </section>
      <InlineError>{action.status.message}</InlineError>
      <div className="row">
        {complete ? <Button asChild>{leave(community ? "Go to Home" : "Go to Your Communities")}</Button> : <>
          <Button type="button" variant={next === undefined ? "primary" : "secondary"} disabled={action.pending}
            pending={action.pending && skipping === undefined} onClick={finish}>{next === undefined ? "Finish setup" : "Skip remaining steps"}</Button>
          <Button asChild variant="quiet">{leave("Do this later")}</Button>
        </>}
      </div>
    </div>
  </div>;
}
