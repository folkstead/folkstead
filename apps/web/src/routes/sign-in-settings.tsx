import { Link, useRouter } from "@tanstack/react-router";
import { useContext, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { z } from "zod";
import { contactEmailSchema, signInSettingsSchema, signInStatusSchema, usernameSchema } from "@folkstead/contracts/account";
import { Button, Field, InlineError, Notice, PageHeader, SectionHeading } from "@folkstead/ui/controls";
import { api, ApiError, auth, browserPasskeys, formText, jsonPost, NoticeContext, useAction } from "#platform/web";
import { passkeyAuth } from "../passkey-client";

const passkeysSchema = z.array(z.object({ id: z.string(), name: z.string().nullable().optional() }));

export async function loadSignInSettings(signal: AbortSignal) {
  const options = { signal, cache: "no-store" as const };
  const [settings, passkeys] = await Promise.all([
    api("/api/auth/sign-in-settings", signInSettingsSchema, options),
    browserPasskeys() ? api("/api/auth/passkey/list-user-passkeys", passkeysSchema, options) : undefined,
  ]);
  return { ...settings, passkeys };
}

export const verifyEmailFragment = /^verifyEmail=[A-Za-z0-9_.-]{1,2048}$/;

function settingsFailure(error: unknown) {
  if (!(error instanceof ApiError)) return "Please try again.";
  if (error.status === 429) return "Too many attempts. Wait a minute and try again.";
  if (error.code === "INVALID_USERNAME_OR_PASSWORD") return "Check your current password and try again.";
  if (error.code === "USERNAME_TAKEN") return "Choose another username. That one is in use.";
  if (error.code === "EMAIL_ALREADY_REGISTERED") return "This email address is already in use.";
  if (error.code === "EMAIL_LINK_UNAVAILABLE") return "This link is unavailable. Make sure you’re signed in to the account that requested it, or request a new link.";
  if (error.code === "VERIFICATION_DELIVERY_FAILED") return "We couldn't send the verification email. Try again.";
  return error.message;
}

export function SignInSettings({ current, token, setup }: {
  current: Awaited<ReturnType<typeof loadSignInSettings>>;
  token?: string | undefined;
  setup?: { reload: () => void; reloading: boolean; actions: (pending: boolean) => ReactNode };
}) {
  const router = useRouter();
  const notice = useContext(NoticeContext);
  const action = useAction();
  const [operation, setOperation] = useState("");
  const [emailSent, setEmailSent] = useState(false);
  const [passkeyName, setPasskeyName] = useState("");
  const [removing, setRemoving] = useState<string>();
  const busy = action.pending || setup?.reloading === true;

  function run(task: string, work: () => Promise<void>) {
    if (busy) return;
    void action.run(async () => {
      setOperation(task);
      try {
        await work();
      } catch (error) {
        action.setStatus({ message: settingsFailure(error), fields: {} });
      }
    });
  }

  function change(method: "username" | "email", event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const password = formText(fields, "password");
    const input = formText(fields, method);
    const parsed = (method === "username" ? usernameSchema : contactEmailSchema).safeParse(input);
    if (!parsed.success) {
      setOperation(method);
      action.setStatus({ message: method === "username"
        ? "Use 3–32 letters, numbers, dashes, or underscores." : "Enter a valid email address.", fields: {} });
      return;
    }
    run(method, async () => {
      if (method === "email") {
        setEmailSent(false);
        await api("/api/auth/request-contact-email", signInStatusSchema, jsonPost({ email: parsed.data, password }));
        setEmailSent(true);
      } else {
        await api("/api/auth/set-username", signInStatusSchema, jsonPost({ username: parsed.data, password }));
        notice("Username saved.");
        await router.invalidate();
      }
      form.reset();
    });
  }

  function verifyEmail() {
    if (!token) return;
    run("verify", async () => {
      await api("/api/auth/verify-contact-email", signInStatusSchema, jsonPost({ token }));
      await router.navigate({ to: "/account/sign-in", hash: "", replace: true });
      await router.invalidate();
      notice("Email verified.");
    });
  }

  function addPasskey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = passkeyName.trim() || "Passkey";
    run("add", async () => {
      const { error } = await passkeyAuth.passkey.addPasskey({ name });
      if (error) throw new ApiError(400);
      setPasskeyName("");
      if (setup) setup.reload();
      else await router.invalidate();
      notice("Passkey added.");
    });
  }

  function removePasskey(id: string) {
    run("remove", async () => {
      const { error } = await passkeyAuth.passkey.deletePasskey({ id });
      if (error) throw new ApiError(400);
      setRemoving(undefined);
      if (setup) setup.reload();
      else await router.invalidate();
      notice("Passkey removed.");
    });
  }

  function endOtherSessions() {
    run("sessions", async () => {
      const { error } = await auth.revokeOtherSessions();
      if (error) throw new ApiError(400);
      notice("Other sessions ended.");
    });
  }

  const pending = (name: string) => action.pending && operation === name;
  const error = (name: string) => operation === name ? action.status.message : "";
  return <div className="account-page wrap-anywhere">
    {!setup && <PageHeader plain title="Sign-in Methods" back={{ label: "Your Communities", link: <Link to="/communities" /> }}>Manage how you sign in to Folkstead. Your communities don’t see these details.</PageHeader>}
    <div className="stack">
      {token && !current.email && <section className="form-stack border-b border-border pb-4 last:border-b-0">
        <SectionHeading><h2>Verify Your Email</h2></SectionHeading>
        <p>Confirm that you want to add this email address to your Folkstead account.</p>
        <InlineError>{error("verify")}</InlineError>
        <div><Button type="button" disabled={action.pending} pending={pending("verify")} onClick={verifyEmail}>Verify email</Button></div>
      </section>}
      {!setup && <section className="form-stack border-b border-border pb-4 last:border-b-0">
        <SectionHeading><h2>Username</h2></SectionHeading>
        {current.username ? <p>{current.username}</p> : <form className="form-stack" onSubmit={(event) => change("username", event)}>
          <Field label="Username" hint="Use 3–32 letters, numbers, dashes, or underscores."
            controlProps={{ name: "username", autoComplete: "username", autoCapitalize: "none", spellCheck: false, required: true, maxLength: 128, disabled: action.pending }} />
          <Field label="Current password" controlProps={{ name: "password", type: "password", autoComplete: "current-password", required: true, maxLength: 128, disabled: action.pending }} />
          <InlineError>{error("username")}</InlineError>
          <div><Button type="submit" disabled={action.pending} pending={pending("username")}>Add username</Button></div>
        </form>}
      </section>}
      <section className="form-stack border-b border-border pb-4 last:border-b-0">
        <SectionHeading><h2>Email Address</h2></SectionHeading>
        {current.email ? <p>{current.email}</p> : <form className="form-stack" onSubmit={(event) => change("email", event)}>
          <p>A verified email lets you reset your password and join communities that require an address.</p>
          <Field label="Email address" controlProps={{ name: "email", type: "email", autoComplete: "email", required: true, maxLength: 254, disabled: busy }} />
          <Field label="Current password" controlProps={{ name: "password", type: "password", autoComplete: "current-password", required: true, maxLength: 128, disabled: busy }} />
          <InlineError>{error("email")}</InlineError>
          <div><Button type="submit" disabled={busy} pending={pending("email")}>Send verification email</Button></div>
          {emailSent && <Notice label="Email sent" role="status">Check your email for a verification link. Open it while signed in to this account.</Notice>}
        </form>}
      </section>
      <section className="form-stack border-b border-border pb-4 last:border-b-0">
        <SectionHeading><h2>Passkeys</h2></SectionHeading>
        {current.passkeys ? <>
          <p>Add a passkey on a second device or security key as a backup.</p>
          {current.passkeys.length > 0 && <ul className="item-rows">
            {current.passkeys.map(({ id, name }) => <li key={id} className="stack-tight">
              <div className="row"><span>{name ?? "Passkey"}</span>
                <Button type="button" variant="secondary" disabled={busy} onClick={() => setRemoving(id)}>Remove<span className="sr-only"> {name ?? "passkey"}</span></Button></div>
              {removing === id && <div className="row">
                <Button type="button" variant="danger" disabled={busy} pending={pending("remove")} onClick={() => removePasskey(id)}>Confirm removal</Button>
                <Button type="button" variant="quiet" disabled={busy} onClick={() => setRemoving(undefined)}>Cancel</Button>
              </div>}
            </li>)}
          </ul>}
          <form className="form-stack" onSubmit={addPasskey}>
            <Field label="Passkey name (optional)" controlProps={{ value: passkeyName, onChange: (event) => setPasskeyName(event.target.value), maxLength: 80, disabled: busy }} />
            <div><Button type="submit" disabled={busy} pending={pending("add")}>Add passkey</Button></div>
          </form>
          <InlineError>{error("add") || error("remove")}</InlineError>
        </> : <p>Open Folkstead in a browser that supports passkeys to manage them.</p>}
      </section>
      {!setup && <section className="form-stack border-b border-border pb-4 last:border-b-0">
        <SectionHeading><h2>Other Sessions</h2></SectionHeading>
        <p>Sign out everywhere else if you lose a device or security key.</p>
        <InlineError>{error("sessions")}</InlineError>
        <div><Button type="button" variant="secondary" disabled={action.pending} pending={pending("sessions")} onClick={endOtherSessions}>End other sessions</Button></div>
      </section>}
      {setup?.actions(busy)}
    </div>
  </div>;
}
