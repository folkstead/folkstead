import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { communitySchema } from "@folkstead/contracts/community";
import { acceptInvitationSchema, invitationPreviewSchema, invitationRegistrationSchema } from "#invitations/contracts";
import { signInStatusSchema } from "@folkstead/contracts/account";
import { ageConfirmationError, ageConfirmationLabel } from "@folkstead/contracts/legal";
import type { InvitationPreview } from "#invitations/contracts";
import { Button, Field, InlineError, PageHeader, SectionHeading } from "@folkstead/ui/controls";
import { api, ApiError, CommunityPreview, detailsReuseWarning, flushSession, forgetAccount, jsonPost, SignOut, useAction } from "#platform/web";

const admittedSchema = z.object({ slug: z.string() });

export const invitationEmailHint = "If the invitation message names an email address, use that address. If it came by email, use the address that received it.";

function enrollmentKey(token: string) {
  const storageKey = "folkstead:invitation-enrollment:" + token;
  const saved = sessionStorage.getItem(storageKey);
  if (saved) return saved;
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const key = btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  sessionStorage.setItem(storageKey, key);
  return key;
}

export function InvitationUnavailable({ token }: { token: string }) {
  return (
    <div className="status-page account-page">
      <PageHeader plain title="This invitation is unavailable.">It may have expired, been used, or been sent to a different email address.</PageHeader>
      <div className="stack">
        <p>{invitationEmailHint}</p>
        <p>Ask the sender for a new link if you still can’t open the invitation.</p>
        <p><Link to="/account/sign-in">Add or verify an email for your account</Link></p>
        <div className="row">
          <SignOut next={"/invitations/" + encodeURIComponent(token)} label="Sign in with a different account" variant="secondary" />
          <Button asChild variant="secondary"><Link to="/communities">Your Communities</Link></Button>
        </div>
      </div>
    </div>
  );
}

export function JoinPage({ token, preview, suggestedName, onJoined, enrollment = false }: {
  token: string;
  preview: InvitationPreview;
  /** The preferred name from the signed-in account's Your Details, when it asked to have it suggested. */
  suggestedName?: string | undefined;
  onJoined: () => void;
  enrollment?: boolean;
}) {
  const navigate = useNavigate();
  const destination = "/invitations/" + encodeURIComponent(token);
  // The inviter's suggestion comes first. Held as it was when the page opened.
  const [prefill] = useState(() => ({ name: preview.proposedDisplayName ?? suggestedName ?? "", fromDetails: !preview.proposedDisplayName && !!suggestedName }));
  const [displayName, setDisplayName] = useState(prefill.name);
  const [username, setUsername] = useState("");
  const [consent, setConsent] = useState<string>();
  const [refreshed, setRefreshed] = useState<InvitationPreview>();
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [needsRecovery, setNeedsRecovery] = useState(false);
  const [reloading, setReloading] = useState(false);
  const { pending, status, setStatus, run } = useAction();
  const current = refreshed ?? preview;

  // Signed out, this tab acts as nobody: whoever signed out elsewhere leaves nothing behind here.
  useEffect(() => {
    if (enrollment) forgetAccount();
  }, [enrollment]);

  async function handleUnavailable(error: unknown, isCurrent: () => boolean) {
    if (error instanceof ApiError && error.status === 404) {
      if (isCurrent()) setUnavailable(true);
    } else if (error instanceof ApiError && error.status === 401) {
      if (isCurrent()) await navigate({ to: "/sign-in", search: { next: destination } });
    } else throw error;
  }

  async function refreshGuidelines(isCurrent: () => boolean) {
    try {
      const latest = await api("/api" + destination + (enrollment ? "/enrollment" : ""), invitationPreviewSchema);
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
    const acceptance = { displayName, guidelinesAccepted: consent === current.guidelines, guidelines: current.guidelines };
    const parsed = acceptInvitationSchema.safeParse(acceptance);
    const form = new FormData(event.currentTarget);
    const credentials = enrollment ? invitationRegistrationSchema.safeParse({
      username, password: form.get("password"), ageConfirmed: form.has("ageConfirmed"), enrollmentKey: enrollmentKey(token), acceptance,
    }) : undefined;
    if (!parsed.success || (credentials && !credentials.success)) {
      const profileErrors = parsed.success ? {} : z.flattenError(parsed.error).fieldErrors;
      const accountErrors = credentials && !credentials.success ? z.flattenError(credentials.error).fieldErrors : {};
      setStatus({ message: "Complete the highlighted fields.", fields: {
        ...(profileErrors.displayName ? { displayName: ["Enter the name you’d like to use here."] } : {}),
        ...(profileErrors.guidelinesAccepted ? { guidelinesAccepted: ["Accept the guidelines to join."] } : {}),
        ...(accountErrors.username ? { username: ["Use 3–32 letters, numbers, dashes, or underscores."] } : {}),
        ...(accountErrors.password ? { password: ["Use at least 8 characters."] } : {}),
        ...(accountErrors.ageConfirmed ? { ageConfirmed: [ageConfirmationError] } : {}),
      } });
      return;
    }
    void run(async (isCurrent) => {
      setReloading(false);
      setNeedsRecovery(false);
      try {
        if (credentials?.success) {
          const joined = await api("/api" + destination + "/enrollment", admittedSchema, jsonPost(credentials.data));
          forgetAccount();
          await api("/api/auth/sign-in/username", signInStatusSchema, jsonPost({ username: credentials.data.username, password: credentials.data.password }));
          await flushSession();
          sessionStorage.removeItem("folkstead:invitation-enrollment:" + token);
          if (isCurrent()) {
            onJoined();
            // A new account has nothing saved to copy.
            await navigate({ to: "/c/$slug/setup", params: { slug: joined.slug }, replace: true });
          }
          return;
        }
        const community = await api("/api" + destination + "/accept", communitySchema, jsonPost(parsed.data));
        if (isCurrent()) {
          onJoined();
          await navigate({ to: "/c/$slug/start", params: { slug: community.slug }, replace: true,
            state: { detailsReview: prefill.fromDetails ? "warned" : "offer" } });
        }
      } catch (error) {
        if (error instanceof ApiError && error.code === "INVITATION_GUIDELINES_CHANGED") {
          if (!isCurrent()) return;
          setConsent(undefined);
          setNeedsRefresh(true);
          await refreshGuidelines(isCurrent);
        } else if (error instanceof ApiError && error.code === "RECOVERY_METHOD_REQUIRED") {
          if (isCurrent()) setNeedsRecovery(true);
        } else if (error instanceof ApiError && enrollment && error.code === "ALREADY_SIGNED_IN") {
          if (isCurrent()) location.assign(destination);
        } else if (error instanceof ApiError && enrollment && error.code === "ENROLLMENT_NOT_FOUND") {
          if (isCurrent()) setStatus({ message: "Use the same password you first entered. If this attempt expired, reopen the link in a new tab.", fields: {} });
        } else if (error instanceof ApiError && enrollment && error.status === 429) {
          if (isCurrent()) setStatus({ message: "Too many attempts. Wait and try this invitation again.", fields: {} });
        } else await handleUnavailable(error, isCurrent);
      }
    });
  }

  if (unavailable) return <InvitationUnavailable token={token} />;

  const nameError = status.fields.displayName?.[0];
  const consentError = status.fields.guidelinesAccepted?.[0];
  const ageError = status.fields.ageConfirmed?.[0];
  return (
    <div className="account-page wrap-anywhere">
      <PageHeader plain eyebrow="You’re invited" title={"A seat at " + current.name + "."}>{current.purpose}</PageHeader>
      <div className="layout">
        <form className="form-stack min-w-0" onSubmit={join} aria-busy={pending} data-release-editing={displayName !== prefill.name || Boolean(username || consent) || pending || undefined}>
          {enrollment && <>
            <p>Already have a Folkstead account? <Link to="/sign-in" search={{ next: destination }}>Sign in to join</Link>.</p>
            <Field label="Username" hint="Your sign-in name is private. Use 3–32 letters, numbers, dashes, or underscores." error={status.fields.username?.[0]}
              controlProps={{ name: "username", autoComplete: "username", autoCapitalize: "none", spellCheck: false, value: username,
                onChange: (event) => setUsername(event.target.value), required: true, maxLength: 128, disabled: pending }} />
            <Field label="Password" hint="Use at least 8 characters." error={status.fields.password?.[0]}
              controlProps={{ name: "password", type: "password", autoComplete: "new-password", minLength: 8, maxLength: 128, required: true, disabled: pending }} />
            <div className="field">
              <label className="check check-row">
                <input type="checkbox" name="ageConfirmed" required disabled={pending} aria-invalid={!!ageError}
                  aria-describedby={ageError ? "join-age-error" : undefined} />
                <span>{ageConfirmationLabel}</span>
              </label>
              <InlineError id="join-age-error">{ageError}</InlineError>
            </div>
            <hr className="rule" />
          </>}
          <Field label="Your name here" error={nameError}
            hint={(preview.proposedDisplayName ? "Your inviter suggested this name. You can change it. " : prefill.fromDetails ? "From Your Details. You can change it. " : "")
              + "All members here will see this name." + (enrollment ? "" : " You can review other details after joining.")}
            controlProps={{ name: "displayName", value: displayName, onChange: (event) => setDisplayName(event.target.value), required: true, maxLength: 60, disabled: pending }} />
          {prefill.fromDetails && <p className="reuse-note">{detailsReuseWarning}</p>}
          <hr className="rule" />
          <section className="join-guidelines">
            <SectionHeading><h2>Our Guidelines</h2></SectionHeading>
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
          {needsRecovery && <InlineError>Add a verified email or a passkey in <Link to="/account/sign-in">Sign-in Methods</Link>, then return to this invitation.</InlineError>}
          {needsRefresh && <div><Button type="button" variant="secondary" disabled={pending} pending={pending && reloading} onClick={() => void run(async (isCurrent) => {
            setReloading(true);
            await refreshGuidelines(isCurrent);
          })}>Reload guidelines</Button></div>}
          <Button type="submit" disabled={needsRefresh || pending} pending={pending && !reloading}>{enrollment ? "Create account and join" : "Join community"}</Button>
        </form>
        <CommunityPreview name={current.name} purpose={current.purpose} />
      </div>
    </div>
  );
}
