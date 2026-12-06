import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { communitySchema } from "../../../../libs/contracts/src/community";
import { acceptInvitationSchema } from "../../../../libs/contracts/src/invitation";
import type { invitationPreviewSchema } from "../../../../libs/contracts/src/invitation";
import { Button, Input } from "../../../../libs/ui/src/controls";
import { ApiError, api, jsonPost } from "../api";
import { useAction } from "../state";
import { CommunityPreview, Intro } from "./communities";
import { SignOut } from "./auth";

type InvitationPreview = z.infer<typeof invitationPreviewSchema>;

export function InvitationUnavailable({ token }: { token: string }) {
  return (
    <>
      <Intro title="This invitation is unavailable." />
      <section className="panel form-stack">
        <p>This link may have expired or been sent to a different email address. Sign in with the verified email that received the invitation, or ask the sender for a new link.</p>
        <div className="row">
          <SignOut next={"/invitations/" + encodeURIComponent(token)} label="Sign in with a different account" />
          <Link to="/communities">Your communities</Link>
        </div>
      </section>
    </>
  );
}

export function JoinPage({ token, preview, onJoined }: {
  token: string;
  preview: InvitationPreview;
  onJoined: () => void;
}) {
  const navigate = useNavigate();
  const [displayName, setDisplayName] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const { pending, status, setStatus, run } = useAction();

  function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = acceptInvitationSchema.safeParse({ displayName, guidelinesAccepted: agreed });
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
      try {
        const community = await api("/api/invitations/" + encodeURIComponent(token) + "/accept", communitySchema, jsonPost(parsed.data));
        if (isCurrent()) {
          onJoined();
          await navigate({ to: "/c/$slug/welcome", params: { slug: community.slug }, replace: true });
        }
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) setUnavailable(true);
        else if (error instanceof ApiError && error.status === 401) {
          if (isCurrent()) await navigate({ to: "/sign-in", search: { next: "/invitations/" + encodeURIComponent(token) } });
        } else throw error;
      }
    });
  }

  if (unavailable) return <InvitationUnavailable token={token} />;

  const nameError = status.fields.displayName?.[0];
  const consentError = status.fields.guidelinesAccepted?.[0];
  return (
    <>
      <Intro label="You’re invited" title={"A seat at " + preview.name + "."}>{preview.purpose}</Intro>
      <div className="layout">
        <form className="panel form-stack" onSubmit={join} aria-busy={pending}>
          <label>Your name here
            <Input name="displayName" value={displayName} onChange={(event) => setDisplayName(event.target.value)} required maxLength={60} disabled={pending} aria-invalid={!!nameError} aria-describedby={nameError ? "join-name-error" : "join-name-hint"} />
            {nameError && <span className="error" id="join-name-error">{nameError}</span>}
            <span className="hint" id="join-name-hint">This profile is visible only within this community.</span>
          </label>
          <hr className="rule" />
          <section>
            <h2>Our guidelines</h2>
            <p className="reading-text">{preview.guidelines}</p>
          </section>
          <label className="check">
            <input type="checkbox" name="guidelinesAccepted" required checked={agreed} disabled={pending} onChange={(event) => setAgreed(event.target.checked)} aria-invalid={!!consentError} aria-describedby={consentError ? "join-consent-error" : undefined} />
            <span>I agree to these community guidelines.</span>
          </label>
          {consentError && <p className="error" id="join-consent-error">{consentError}</p>}
          {status.message && <p className="error" role="alert">{status.message}</p>}
          <Button type="submit" disabled={pending}>Join community</Button>
        </form>
        <CommunityPreview name={preview.name} purpose={preview.purpose} />
      </div>
    </>
  );
}
