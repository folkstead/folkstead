import { Link, useRouter, useRouterState } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Button, Field, InlineError, Notice, PageHeader, SectionHeading } from "@folkstead/ui/controls";
import { api, ApiError, auth, browserPasskeys, flushSession, formText, isNative, jsonPost, useAction } from "#platform/web";
import { invitationReturn, signInStatusSchema } from "@folkstead/contracts/account";
import { ageConfirmationError, ageConfirmationLabel, legalPages } from "@folkstead/contracts/legal";
import { invitationEmailHint } from "#invitations/web";
import { passkeyAuth } from "../passkey-client";
import { verifyEmailFragment } from "./sign-in-settings";

type Mode = "signin" | "signup" | "recover" | "reset";

export { invitationReturn };

/** The public demo is its own site with its own cookies, so visiting it leaves this site's session alone. */
const demoLoginUrl = "https://dev.folkstead.app/dev/demo";

const titles = {
  signin: "Your people are here.",
  signup: "Create Your Account",
  recover: "Reset Your Password",
  reset: "Choose a New Password",
};

const descriptions: Record<Mode, string | undefined> = {
  signin: "Sign in once. Choose how you show up in each community.",
  signup: "One account for every community you join. You choose a separate name in each.",
  recover: "Enter your email address and we’ll send you a link to choose a new password.",
  reset: undefined,
};

interface AuthPageProps {
  mode: Mode;
  next?: string | undefined;
  token?: string | undefined;
  communityToken?: string | undefined;
}

export function AuthPage({ mode, next, token, communityToken }: AuthPageProps) {
  const { pending, status, setStatus, run } = useAction();
  const signInError = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const demoHintId = useId();
  const page = useRef<HTMLDivElement>(null);
  const [notice, setNotice] = useState("");
  const [unverifiedEmail, setUnverifiedEmail] = useState("");
  const [signupComplete, setSignupComplete] = useState(false);
  const [verificationSent, setVerificationSent] = useState(false);
  // What a new account typed, kept so a wrong address can be corrected.
  const [entered, setEntered] = useState<{ name: string; email: string }>();
  const [resending, setResending] = useState(false);
  const [usingPasskey, setUsingPasskey] = useState(false);
  const fromInvitation = next !== undefined && invitationReturn.test(next);
  const hash = useRouterState({ select: (state) => state.location.hash });
  const signedInDestination = next === "/account/sign-in" && verifyEmailFragment.test(hash) ? next + "#" + hash : next ?? "/";
  const nextSearch = { next };
  // A new account starts with its own setup unless something else, such as an invitation, brought the person here.
  const firstStop = next ?? (mode === "signup" ? "/account/setup" : undefined);
  const callbackURL = firstStop ? "/sign-in?next=" + encodeURIComponent(firstStop) : "/sign-in";
  const emailField = mode !== "reset";
  const passwordField = mode !== "recover";
  const communityReset = communityToken !== undefined;
  const invalidReset = mode === "reset" && (communityReset ? !/^[A-Za-z0-9_-]{43}$/.test(communityToken) : !token);
  const communityResetUnavailable = "This reset link is unavailable. Ask your community’s owner or an admin for help.";
  const ageError = status.fields.ageConfirmed?.[0];
  // Not beside an invitation, which it would lead away from, or in the phone app, which shows no demo entry.
  const offerDemo = (mode === "signin" || mode === "signup") && !signupComplete && !fromInvitation && !isNative;

  useEffect(() => {
    if (mode !== "signin" || !status.message) return;
    const error = signInError.current;
    const viewport = window.visualViewport;
    const bottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
    if (error && error.getBoundingClientRect().bottom > bottom) {
      error.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
  }, [mode, status.message]);

  useEffect(() => {
    // The focused button is gone and the address has not changed, so move focus to the title to announce the step.
    if (signupComplete) page.current?.querySelector("h1")?.focus({ preventScroll: true });
  }, [signupComplete]);

  useEffect(() => {
    if (signupComplete || !entered) return;
    const email = form.current?.elements.namedItem("email");
    if (email instanceof HTMLInputElement) email.focus();
  }, [signupComplete, entered]);

  function setError(message: string) {
    setStatus({ message, fields: {} });
  }

  async function sendVerification(email: string) {
    try {
      const result = await auth.sendVerificationEmail({ email, callbackURL });
      // A tab left behind after the link signed this browser in moves on instead of reporting a failure.
      if (result.error?.code === "EMAIL_ALREADY_VERIFIED") {
        location.assign(firstStop ?? "/");
        return false;
      }
      if (result.error) throw new Error("Verification mail failed");
      return true;
    } catch {
      setError("We couldn't send verification mail. Please try again.");
      return false;
    }
  }

  function resend(email: string) {
    void run(async () => {
      setResending(true);
      setNotice("");
      if (!await sendVerification(email)) return;
      // The check-your-email step already says to open the link, so a first success there only needs that line.
      if (!signupComplete) setNotice("Check your email for a verification link, then sign in.");
      else {
        setVerificationSent(true);
        setNotice("We sent another verification email.");
      }
    });
  }

  function correctAddress() {
    setSignupComplete(false);
    setVerificationSent(false);
    setUnverifiedEmail("");
    setNotice("");
    setStatus({ message: "", fields: {} });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (signupComplete) return;
    const data = new FormData(event.currentTarget);
    const ageConfirmed = data.has("ageConfirmed");
    if (mode === "signup" && !ageConfirmed) {
      setStatus({ message: "", fields: { ageConfirmed: [ageConfirmationError] } });
      return;
    }
    const email = formText(data, "email").trim();
    const password = formText(data, "password");
    void run(async (isCurrent) => {
      setResending(false);
      setUsingPasskey(false);
      setNotice("");
      setUnverifiedEmail("");
      switch (mode) {
        case "signin": {
          if (!email.includes("@")) {
            try {
              await api("/api/auth/sign-in/username", signInStatusSchema, jsonPost({ username: email, password }));
              await flushSession();
              if (isCurrent()) location.assign(signedInDestination);
            } catch (error) {
              if (error instanceof ApiError && error.status === 401) setError("Check your username and password and try again.");
              else if (error instanceof ApiError && error.status === 429) setError("Too many sign-in attempts. Wait a minute and try again.");
              else throw error;
            }
            break;
          }
          const result = await auth.signIn.email({ email, password });
          if (!result.error) {
            await flushSession();
            if (isCurrent()) location.assign(signedInDestination);
          } else if (result.error.code === "EMAIL_NOT_VERIFIED") {
            setUnverifiedEmail(email);
            setError("Verify your email address before signing in.");
          } else {
            setError("We couldn't sign you in. Check your email and password and try again.");
          }
          break;
        }
        case "signup": {
          const registration = { name: formText(data, "name").trim(), email, password, callbackURL, ageConfirmed };
          const result = await auth.signUp.email(registration);
          if (result.error) {
            setError("We couldn't complete signup. Check your details or request another verification email.");
          } else {
            setVerificationSent(await sendVerification(email));
            setEntered({ name: registration.name, email });
            setSignupComplete(true);
          }
          setUnverifiedEmail(email);
          break;
        }
        case "recover": {
          const result = await auth.requestPasswordReset({ email, redirectTo: "/reset-password" });
          if (result.error) setError("We couldn't process your request. Please try again.");
          else setNotice("If this address has a Folkstead account, check your email for a reset link.");
          break;
        }
        case "reset": {
          if (communityReset) {
            try {
              await api("/api/auth/redeem-community-password-reset", signInStatusSchema, jsonPost({ token: communityToken, password }));
              if (isCurrent()) location.replace("/sign-in");
            } catch (error) {
              if (error instanceof ApiError && error.status === 400) setError(communityResetUnavailable);
              else if (error instanceof ApiError && error.status === 429) setError("Too many attempts. Wait a minute and try again.");
              else throw error;
            }
            break;
          }
          if (!token) return;
          const result = await auth.resetPassword({ token, newPassword: password });
          if (result.error) setError("This reset link is invalid or expired. Request a new one.");
          else if (isCurrent()) location.assign("/sign-in");
          break;
        }
      }
    }, "Folkstead is temporarily unavailable. Please try again.");
  }

  function signInWithPasskey() {
    void run(async (isCurrent) => {
      setUsingPasskey(true);
      const result = await passkeyAuth.signIn.passkey();
      if (result.error) setError("We couldn't sign you in with a passkey. Try again or use your password.");
      else {
        await flushSession();
        if (isCurrent()) location.assign(signedInDestination);
      }
    });
  }

  const action = {
    signin: "Sign in",
    signup: "Create account",
    recover: "Send reset link",
    reset: "Save password",
  }[mode];

  return (
    <div ref={page} className="account-page">
      <PageHeader plain title={signupComplete ? "Check Your Email" : mode === "signup" && fromInvitation
        ? "You’re invited to a community on Folkstead."
        : titles[mode]}>{signupComplete ? undefined : fromInvitation ? invitationEmailHint : descriptions[mode]}</PageHeader>
      <div className="auth-layout">
        <form ref={form} className="form-stack min-w-0 wrap-anywhere" onSubmit={submit} aria-busy={pending} data-release-editing={pending || undefined}>
          {!invalidReset && !signupComplete && <>
            {mode === "signup" && <Field label="Name" controlProps={{ name: "name", autoComplete: "name", defaultValue: entered?.name, maxLength: 80, disabled: pending, required: true }} />}
            {emailField && <Field label={mode === "signin" ? "Email address or username" : "Email address"}
              controlProps={{ type: mode === "signin" ? "text" : "email", name: "email",
                autoComplete: mode === "signin" ? "username" : "email", autoCapitalize: "none", spellCheck: false,
                defaultValue: entered?.email,
                maxLength: 254, disabled: pending, required: true }} />}
            {passwordField && <Field label="Password" hint={mode === "signin" ? undefined : "Use at least 8 characters."} controlProps={{
              type: "password",
              name: "password",
              "aria-describedby": mode === "signin" && status.message ? "sign-in-error" : undefined,
              autoComplete: mode === "signin" ? "current-password" : "new-password",
              minLength: mode === "signin" ? undefined : 8,
              maxLength: 128,
              disabled: pending,
              required: true,
            }} />}
            {mode === "signup" && <div className="field">
              <label className="check check-row">
                <input type="checkbox" name="ageConfirmed" required disabled={pending} aria-invalid={!!ageError}
                  aria-describedby={ageError ? "signup-age-error" : undefined} />
                <span>{ageConfirmationLabel}</span>
              </label>
              <InlineError id="signup-age-error">{ageError}</InlineError>
            </div>}
            {mode === "signin" && status.message && <div ref={signInError}><InlineError id="sign-in-error">{status.message}</InlineError></div>}
            <Button type="submit" disabled={pending} pending={pending && !resending && !usingPasskey}>{action}</Button>
            {mode === "signin" && browserPasskeys() && <Button type="button" variant="secondary"
              disabled={pending} pending={pending && usingPasskey} onClick={signInWithPasskey}>Sign in with a passkey</Button>}
          </>}
          {signupComplete && <>
            <p><strong>{unverifiedEmail}</strong></p>
            {verificationSent && <p>Open the link we sent to finish, on this phone if you can.</p>}
          </>}
          {(invalidReset || (mode !== "signin" && status.message)) && <InlineError>{invalidReset
            ? communityReset ? communityResetUnavailable : "This reset link is invalid or expired. Request a new one."
            : status.message}</InlineError>}
          {notice && !signupComplete && <Notice label="Check your email" role="status">{notice}</Notice>}
          {unverifiedEmail && (
            <Button type="button" variant="secondary" disabled={pending} pending={pending && resending}
              onClick={() => resend(unverifiedEmail)}>Resend verification email</Button>
          )}
          {signupComplete && <Button type="button" variant="quiet" disabled={pending} onClick={correctAddress}>Wrong address?</Button>}
          {/* Below the buttons, so a resend never moves them. */}
          {notice && signupComplete && <Notice label="Email sent" role="status">{notice}</Notice>}
          <div className="auth-links">
            {mode === "signup" && fromInvitation && !signupComplete
              ? <p>Already have an account? <Link to="/sign-in" search={nextSearch}>Sign in</Link></p>
              : mode !== "signin" && <Link to="/sign-in" search={signupComplete && firstStop ? { next: firstStop } : nextSearch}>Sign in</Link>}
            {mode === "signin" && <Link to="/sign-up" search={nextSearch}>Create an account</Link>}
            {(mode === "signin" || mode === "reset") && <Link to="/forgot-password">Forgot your password?</Link>}
          </div>
          {(mode === "signin" || mode === "signup") && <nav className="auth-links" aria-label="Legal information">
            {Object.values(legalPages).map(({ path, title }) => <Link key={path} to={path}>{title}</Link>)}
          </nav>}
          {mode === "recover" && <p className="hint">If you joined without email, sign in with a passkey if you have one, or ask your community’s owner or an admin for help.</p>}
          {offerDemo && <div className="auth-demo">
            <Button asChild variant="secondary"><a href={demoLoginUrl} aria-describedby={demoHintId}>Demo Login</a></Button>
            <p id={demoHintId} className="hint">Explore sample communities without an account.</p>
          </div>}
        </form>
        {mode === "signin" && !fromInvitation && <aside className="preview">
          <SectionHeading><h2>A Community of Your Own</h2></SectionHeading>
          <p>Bring people together around something that matters to you.</p>
          <p>Anyone with a Folkstead account can create a community. You decide whom to invite.</p>
        </aside>}
      </div>
    </div>
  );
}

export function PasswordResetNotice({ noticeId }: { noticeId: string }) {
  const router = useRouter();
  const { pending, status, run } = useAction();
  return <Notice label="Password reset" className="password-reset-notice stack-tight" aria-label="Password reset notice">
    <p role="status">Your password was reset using a link from a community admin or owner. You were signed out on all devices.</p>
    <InlineError>{status.message}</InlineError>
    <div><Button type="button" variant="secondary" pending={pending} onClick={() => void run(async () => {
      await api("/api/session/password-reset-notice/acknowledge", signInStatusSchema, jsonPost({ noticeId }));
      await router.invalidate();
    }, "We couldn’t dismiss this notice. Try again.")}>Dismiss notice</Button></div>
  </Notice>;
}
