import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { communitySchema } from "@folkstead/contracts/community";
import { acceptInvitationSchema, invitationPreviewSchema } from "#invitations/contracts";
import type { InvitationPreview } from "#invitations/contracts";
import { Button, Field, InlineError, PageHeader } from "@folkstead/ui/controls";
import { api, ApiError, CommunityPreview, jsonPost, SignOut, useAction } from "#platform/web";

export function InvitationUnavailable({ token }: { token: string }) {
  return (
    <div className="status-page account-page">
      <PageHeader title="This invitation is unavailable.">It may have expired, been used, or been sent to a different email address.</PageHeader>
      <div className="stack">
        <p>Sign in with the verified email that received the invitation, or ask the sender for a new link.</p>
        <div className="row">
          <SignOut next={"/invitations/" + encodeURIComponent(token)} label="Sign in with a different account" variant="secondary" />
          <Button asChild variant="secondary"><Link to="/communities">Your Communities</Link></Button>
        </div>
      </div>
    </div>
  );
}

export function JoinPage({ token, preview, onJoined }: {
  token: string;
  preview: InvitationPreview;
  onJoined: () => void;
}) {
  const navigate = useNavigate();
  const destination = "/invitations/" + encodeURIComponent(token);
  const [displayName, setDisplayName] = useState("");
  const [consent, setConsent] = useState<string>();
  const [refreshed, setRefreshed] = useState<InvitationPreview>();
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [reloading, setReloading] = useState(false);
  const { pending, status, setStatus, run } = useAction();
  const current = refreshed ?? preview;

  async function handleUnavailable(error: unknown, isCurrent: () => boolean) {
    if (error instanceof ApiError && error.status === 404) {
      if (isCurrent()) setUnavailable(true);
    } else if (error instanceof ApiError && error.status === 401) {
      if (isCurrent()) await navigate({ to: "/sign-in", search: { next: destination } });
    } else throw error;
  }

  async function refreshGuidelines(isCurrent: () => boolean) {
    try {
      const latest = await api("/api" + destination, invitationPreviewSchema);
      if (!isCurrent()) return;
      setRefreshed(latest);
      setNeedsRefresh(false);
      setStatus({ message: "The community guidelines changed. Read and accept the updated guidelines to join.", fields: {} });
    } catch (error) {
      await handleUnavailable(error, isCurrent);
    }
  }

  function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (needsRefresh) return;
    const parsed = acceptInvitationSchema.safeParse({ displayName, guidelinesAccepted: consent === current.guidelines, guidelines: current.guidelines });
    if (!parsed.success) {
      const { fieldErrors } = z.flattenError(parsed.error);
      setStatus({
        message: "Complete the highlighted fields.",
        fields: {
          ...(fieldErrors.displayName ? { displayName: ["Enter the name you’d like to use here."] } : {}),
          ...(fieldErrors.guidelinesAccepted ? { guidelinesAccepted: ["Accept the guidelines to join."] } : {}),
        },
      });
      return;
    }
    void run(async (isCurrent) => {
      setReloading(false);
      try {
        const community = await api("/api" + destination + "/accept", communitySchema, jsonPost(parsed.data));
        if (isCurrent()) {
          onJoined();
          await navigate({ to: "/c/$slug/home", params: { slug: community.slug }, replace: true });
        }
      } catch (error) {
        if (error instanceof ApiError && error.code === "INVITATION_GUIDELINES_CHANGED") {
          if (!isCurrent()) return;
          setConsent(undefined);
          setNeedsRefresh(true);
          await refreshGuidelines(isCurrent);
        } else await handleUnavailable(error, isCurrent);
      }
    });
  }

  if (unavailable) return <InvitationUnavailable token={token} />;

  const nameError = status.fields.displayName?.[0];
  const consentError = status.fields.guidelinesAccepted?.[0];
  return (
    <div className="account-page">
      <PageHeader eyebrow="You’re invited" title={"A seat at " + current.name + "."}>{current.purpose}</PageHeader>
      <div className="layout">
        <form className="panel form-stack" onSubmit={join} aria-busy={pending} data-release-editing={Boolean(displayName || consent) || pending || undefined}>
          <Field label="Your name here" hint="This profile is visible only within this community." error={nameError}
            controlProps={{ name: "displayName", value: displayName, onChange: (event) => setDisplayName(event.target.value), required: true, maxLength: 60, disabled: pending }} />
          <hr className="rule" />
          <section className="join-guidelines">
            <h2>Our Guidelines</h2>
            {needsRefresh ? <p>The community guidelines changed. Load the latest guidelines before joining.</p> : <p className="reading-text">{current.guidelines}</p>}
          </section>
          {/* Absent while the community has Chat off, so nothing describes Chat. */}
          {current.chatHistory && <p>{current.chatHistory === "all"
            ? "You’ll be able to read messages sent before you joined. Your unread count starts when you join."
            : "You’ll see messages sent after you join."}</p>}
          <div className="field">
            <label className="check check-row">
              <input type="checkbox" name="guidelinesAccepted" required checked={consent === current.guidelines} disabled={pending || needsRefresh}
                onChange={(event) => setConsent(event.target.checked ? current.guidelines : undefined)} aria-invalid={!!consentError} aria-describedby={consentError ? "join-consent-error" : undefined} />
              <span>I agree to these community guidelines.</span>
            </label>
            <InlineError id="join-consent-error">{consentError}</InlineError>
          </div>
          <InlineError>{status.message}</InlineError>
          {needsRefresh && <div><Button type="button" variant="secondary" disabled={pending} pending={pending && reloading} onClick={() => void run(async (isCurrent) => {
            setReloading(true);
            await refreshGuidelines(isCurrent);
          })}>Reload guidelines</Button></div>}
          <Button type="submit" disabled={needsRefresh || pending} pending={pending && !reloading}>Join community</Button>
        </form>
        <CommunityPreview name={current.name} purpose={current.purpose} />
      </div>
    </div>
  );
}
