import { Link, useRouter } from "@tanstack/react-router";
import { useContext, useState } from "react";
import type { FormEvent } from "react";
import { Button, Field, Notice, PageHeader } from "@folkstead/ui/controls";
import { forgetAccount } from "../account";
import { auth } from "../auth-client";
import { forgetLastCommunity } from "../last-community";
import { clearListMemory } from "../list-memory";
import { flushSession } from "../native";
import { formText, NoticeContext, useAction } from "../state";

type Mode = "signin" | "signup" | "recover" | "reset";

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
}

/** Signs out of the platform and returns to Sign in, keeping `next` as the destination after the next sign-in. */
export function useSignOut(next?: string) {
  const { pending, status, run } = useAction();
  const router = useRouter();
  const setNotice = useContext(NoticeContext);
  return {
    pending,
    error: status.message,
    signOut: () => void run(async () => {
      const result = await auth.signOut();
      if (result.error) throw new Error("Sign-out failed");
      forgetAccount();
      forgetLastCommunity();
      await flushSession();
      setNotice("");
      clearListMemory();
      router.clearCache();
      await router.navigate({ to: "/sign-in", search: next ? { next } : {}, replace: true });
    }, "We couldn't sign you out. Please try again."),
  };
}

export function SignOut({ next, label = "Sign out", variant = "quiet" }: { next?: string; label?: string; variant?: "quiet" | "secondary" }) {
  const { pending, error, signOut } = useSignOut(next);
  return (
    <div className="stack-tight">
      <Button type="button" variant={variant} pending={pending} onClick={signOut}>{label}</Button>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

export function AuthPage({ mode, next, token }: AuthPageProps) {
  const { pending, status, setStatus, run } = useAction();
  const [notice, setNotice] = useState("");
  const [unverifiedEmail, setUnverifiedEmail] = useState("");
  const [signupComplete, setSignupComplete] = useState(false);
  const nextSearch = next ? { next } : {};
  const callbackURL = next ? "/sign-in?next=" + encodeURIComponent(next) : "/sign-in";
  const emailField = mode !== "reset";
  const passwordField = mode !== "recover";
  const invalidReset = mode === "reset" && !token;

  function setError(message: string) {
    setStatus({ message, fields: {} });
  }

  async function sendVerification(email: string) {
    try {
      const result = await auth.sendVerificationEmail({ email, callbackURL });
      if (result.error) throw new Error("Verification mail failed");
      setNotice("Check your email for a verification link, then sign in.");
    } catch {
      setError("We couldn't send verification mail. Please try again.");
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (signupComplete) return;
    const data = new FormData(event.currentTarget);
    const email = formText(data, "email").trim();
    const password = formText(data, "password");
    void run(async (isCurrent) => {
      setNotice("");
      setUnverifiedEmail("");
      switch (mode) {
        case "signin": {
          const result = await auth.signIn.email({ email, password });
          if (!result.error) {
            await flushSession();
            if (isCurrent()) location.assign(next ?? "/");
          } else if (result.error.code === "EMAIL_NOT_VERIFIED") {
            setUnverifiedEmail(email);
            setError("Verify your email address before signing in.");
          } else {
            setError("We couldn't sign you in. Check your email and password and try again.");
          }
          break;
        }
        case "signup": {
          const result = await auth.signUp.email({ name: formText(data, "name").trim(), email, password, callbackURL });
          setUnverifiedEmail(email);
          if (result.error) {
            setError("We couldn't complete signup. Check your details or request another verification email.");
          } else {
            setSignupComplete(true);
            await sendVerification(email);
          }
          break;
        }
        case "recover": {
          const result = await auth.requestPasswordReset({ email, redirectTo: "/reset-password" });
          if (result.error) setError("We couldn't process your request. Please try again.");
          else setNotice("If this address has a Folkstead account, check your email for a reset link.");
          break;
        }
        case "reset": {
          if (!token) return;
          const result = await auth.resetPassword({ token, newPassword: password });
          if (result.error) setError("This reset link is invalid or expired. Request a new one.");
          else if (isCurrent()) location.assign("/sign-in");
          break;
        }
      }
    }, "Folkstead is temporarily unavailable. Please try again.");
  }

  const action = {
    signin: "Sign in",
    signup: "Create account",
    recover: "Send reset link",
    reset: "Save password",
  }[mode];

  return (
    <>
      <PageHeader title={signupComplete ? "Check Your Email" : titles[mode]}>{signupComplete ? undefined : descriptions[mode]}</PageHeader>
      <div className="auth-layout">
        <form className="panel form-stack" onSubmit={submit} aria-busy={pending} data-release-editing={pending || undefined}>
          {!invalidReset && !signupComplete && <>
            {mode === "signup" && <Field label="Name" controlProps={{ name: "name", autoComplete: "name", maxLength: 80, disabled: pending, required: true }} />}
            {emailField && <Field label="Email address" controlProps={{ type: "email", name: "email", autoComplete: "email", disabled: pending, required: true }} />}
            {passwordField && <Field label="Password" hint={mode === "signin" ? undefined : "Use at least 8 characters."} controlProps={{
              type: "password",
              name: "password",
              autoComplete: mode === "signin" ? "current-password" : "new-password",
              minLength: mode === "signin" ? undefined : 8,
              maxLength: 128,
              disabled: pending,
              required: true,
            }} />}
            <Button type="submit" disabled={pending}>{action}</Button>
          </>}
          {(invalidReset || status.message) && <p className="error" role="alert">{invalidReset ? "This reset link is invalid or expired. Request a new one." : status.message}</p>}
          {notice && <Notice role="status">{notice}</Notice>}
          {unverifiedEmail && (
            <Button type="button" variant="secondary" disabled={pending} onClick={() => void run(async () => {
              setNotice("");
              await sendVerification(unverifiedEmail);
            })}>Resend verification email</Button>
          )}
          <div className="auth-links">
            {mode !== "signin" && <Link to="/sign-in" search={nextSearch}>Sign in</Link>}
            {mode === "signin" && <Link to="/sign-up" search={nextSearch}>Create an account</Link>}
            {(mode === "signin" || mode === "reset") && <Link to="/forgot-password">Forgot your password?</Link>}
          </div>
        </form>
        {mode === "signin" && <aside className="preview">
          <h2>A Community of Your Own</h2>
          <p>Bring people together around something that matters to you.</p>
          <p>Anyone with a Folkstead account can create a community. You decide whom to invite.</p>
        </aside>}
      </div>
    </>
  );
}
