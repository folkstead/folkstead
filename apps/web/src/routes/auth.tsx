import { Link, useRouter } from "@tanstack/react-router";
import { useContext, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Button, Input } from "../../../../libs/ui/src/controls";
import { auth } from "../auth-client";
import { formText, NoticeContext, useAction } from "../state";

type Mode = "signin" | "signup" | "recover" | "reset";

const titles = {
  signin: "Your people are here.",
  signup: "Create your Folkstead account",
  recover: "Reset your password",
  reset: "Choose a new password",
};

interface AuthPageProps {
  mode: Mode;
  next?: string | undefined;
  token?: string | undefined;
}

export function SignOut({ next, label = "Sign out" }: { next?: string; label?: string }) {
  const { pending, status, run } = useAction();
  const router = useRouter();
  const setNotice = useContext(NoticeContext);
  return (
    <div className="signout">
      <Button type="button" variant="secondary" disabled={pending} onClick={() => void run(async () => {
        const result = await auth.signOut();
        if (result.error) throw new Error("Sign-out failed");
        setNotice("");
        router.clearCache();
        await router.navigate({ to: "/sign-in", search: next ? { next } : {}, replace: true });
      }, "We couldn't sign you out. Please try again.")}>{label}</Button>
      {status.message && <p className="error" role="alert">{status.message}</p>}
    </div>
  );
}

export function AuthPage({ mode, next, token }: AuthPageProps) {
  const pendingRef = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [unverifiedEmail, setUnverifiedEmail] = useState("");
  const [signupComplete, setSignupComplete] = useState(false);
  const nextSearch = next ? { next } : {};
  const callbackURL = next ? "/sign-in?next=" + encodeURIComponent(next) : "/sign-in";
  const emailField = mode !== "reset";
  const passwordField = mode !== "recover";
  const invalidReset = mode === "reset" && !token;

  async function run(action: () => Promise<void>) {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch {
      setError("Folkstead is temporarily unavailable. Please try again.");
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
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
    void run(async () => {
      setUnverifiedEmail("");
      switch (mode) {
        case "signin": {
          const result = await auth.signIn.email({ email, password });
          if (!result.error) {
            location.assign(next ?? "/communities");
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
          else location.assign("/sign-in");
          break;
        }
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
    <>
      <section className="intro">
        <h1>{titles[mode]}</h1>
        {mode === "signin" && <p>Sign in once. Choose how you show up in each community.</p>}
      </section>
      <div className="layout">
        <form className="panel form-stack" onSubmit={submit} aria-busy={pending}>
          {!invalidReset && !signupComplete && <>
            {mode === "signup" && <label>Name<Input name="name" autoComplete="name" maxLength={80} disabled={pending} required /></label>}
            {emailField && <label>Email address<Input type="email" name="email" autoComplete="email" disabled={pending} required /></label>}
            {passwordField && <label>Password<Input
              type="password"
              name="password"
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              minLength={mode === "signin" ? undefined : 8}
              maxLength={128}
              disabled={pending}
              required
            /></label>}
            <Button type="submit" disabled={pending}>{action}</Button>
          </>}
          {(invalidReset || error) && <p className="error" role="alert">{invalidReset ? "This reset link is invalid or expired. Request a new one." : error}</p>}
          {notice && <p role="status">{notice}</p>}
          {unverifiedEmail && (
            <Button type="button" variant="secondary" disabled={pending} onClick={() => void run(() => sendVerification(unverifiedEmail))}>Resend verification email</Button>
          )}
          <div className="auth-links">
            {mode !== "signin" && <Link to="/sign-in" search={nextSearch}>Sign in</Link>}
            {mode === "signin" && <Link to="/sign-up" search={nextSearch}>Create an account</Link>}
            {(mode === "signin" || mode === "reset") && <Link to="/forgot-password">Forgot your password?</Link>}
          </div>
        </form>
        {mode === "signin" && <aside className="preview">
          <h2>A community of your own</h2>
          <p>Bring people together around something that matters to you.</p>
          <p>Anyone with a Folkstead account can create a community. You decide whom to invite.</p>
        </aside>}
      </div>
    </>
  );
}
