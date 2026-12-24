import { useRouter } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { Community } from "@folkstead/contracts/community";
import { Button, InlineError, Spinner } from "@folkstead/ui/controls";
import { FirstInvitation } from "#invitations/web";
import { PlanFirstMeetup } from "./plan-first-meetup";
import type { WalkStepId } from "./setup-progress";
import { useLoad } from "#platform/web";
import { profilePages } from "#profile-dates/web/shell";
import { usualTimesPages } from "#usual-times/web/shell";
import { loadSignInSettings, SignInSettings } from "../routes/sign-in-settings";
import { NotificationSettings } from "../routes/notifications";

export interface EditorActions {
  pending?: boolean;
  waitingForEditor?: boolean;
  blocked?: boolean;
  dirty?: boolean;
  submit?: boolean;
  guardChanges?: boolean;
  requiredProfileFields?: boolean;
  /** Replaces "Save and continue" while the step's own action comes first. */
  primary?: ReactNode;
  /** The step's work is confirmed: only Continue is left, quieter when the step has its own main action. */
  ready?: "primary" | "secondary";
}

interface EditorProps {
  actions: (state: EditorActions) => ReactNode;
  onSaved: () => void;
  onAccessDenied: () => Promise<void>;
}

function EditorLoad({ retry, error, children }: { retry: () => void; error: boolean; children: ReactNode }) {
  if (children) return children;
  if (error) return <div className="stack-tight">
    <InlineError>We couldn’t open this step.</InlineError>
    <div><Button variant="secondary" onClick={retry}>Try again</Button></div>
  </div>;
  return <div className="panel"><Spinner label="Opening this step" /></div>;
}

function SetupTimes({ actions, onSaved, onAccessDenied }: EditorProps) {
  const times = useLoad(async (signal) => (await usualTimesPages.load()).loadUsualTimes(signal), { key: "setup-times" });
  const Editor = times.data && usualTimesPages.loaded().UsualTimesEditor;
  return times.data && Editor
    ? <Editor initial={times.data} onSignedOut={onAccessDenied}
      setup={{ onSaved, actions: (state) => actions({ ...state, submit: true }) }} />
    : <>
      <EditorLoad retry={times.reload} error={times.state.status === "error"}>{null}</EditorLoad>
      {actions({ waitingForEditor: true })}
    </>;
}

function SetupProfile({ community, photo, actions, onAccessDenied }: EditorProps & { community: Community; photo: boolean }) {
  const details = useLoad(async (signal) => (await profilePages.load()).loadOwnProfileDetails(community.id, signal), { key: community.id });
  const editors = details.data && profilePages.loaded();
  const router = useRouter();
  if (!details.data || !editors) return <>
    <EditorLoad retry={details.reload} error={details.state.status === "error"}>{null}</EditorLoad>
    {actions({ waitingForEditor: true })}
  </>;
  return photo ? <>
      <p>Help people in {community.name} recognize you. This photo appears only in this community.</p>
      <editors.ProfilePhotoEditor communityId={community.id} membershipId={details.data.membershipId}
        displayName={details.data.displayName} photoVersion={details.data.photoVersion} onAccessDenied={() => void onAccessDenied()} />
      {actions({})}
    </> : <editors.ProfileDateEditor community={community} initial={details.data} onAccessDenied={onAccessDenied}
      // A new name shows in the community around this step. Setup itself must not be read again mid-step.
      onIdentityChanged={() => router.invalidate({ filter: (match) => match.fullPath === "/c/$slug" })}
      setupActions={(state) => actions({ ...state, guardChanges: true })} />;
}

function SetupRecovery({ actions }: EditorProps) {
  const settings = useLoad(loadSignInSettings, { key: "setup-recovery", refreshOnFocus: true });
  if (settings.data && settings.state.status !== "error") return <SignInSettings current={settings.data} setup={{
    reload: settings.reload,
    reloading: settings.reloading,
    actions: (pending) => actions({ pending }),
  }} />;
  return <>
    <EditorLoad retry={settings.reload} error={settings.state.status === "error"}>{null}</EditorLoad>
    {actions({ waitingForEditor: true })}
  </>;
}

export function SetupEditor({ step, accountId, community, ...props }: EditorProps & { step: WalkStepId; accountId: string; community: Community | null }) {
  if (step === "invite") return community && <FirstInvitation accountId={accountId} community={community} actions={props.actions}
    onAccessDenied={props.onAccessDenied} />;
  if (step === "plan") return community && <PlanFirstMeetup community={community} actions={props.actions}
    onAccessDenied={props.onAccessDenied} />;
  if (step === "usual-times") return <SetupTimes {...props} />;
  if (step === "recovery") return <SetupRecovery {...props} />;
  if (step === "notifications") return <NotificationSettings setup={{
    communityId: community?.id,
    actions: (state) => props.actions({ ...state, guardChanges: true }),
  }} />;
  return community && <SetupProfile {...props} community={community} photo={step === "profile-basics"} />;
}
