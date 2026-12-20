import { useEffect, useId, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { accountDeletionOptionsSchema, deleteAccountPasskeyHeader } from "@folkstead/contracts/account";
import { Button, Field, InlineError, Spinner } from "@folkstead/ui/controls";
import { ModalDialog } from "@folkstead/ui/modal-dialog";
import { api, apiAction, ApiError, browserPasskeys, jsonPost, useFinishSignOut } from "#platform/web";
import { passkeyAuth } from "../passkey-client";

const path = "/api/auth/delete-my-account";
const deleted = z.object({ status: z.literal(true) });
const ownerBlock = "Transfer ownership or close each community where you are the only owner before deleting your account.";

export function DeleteAccount({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  const formId = useId();
  const finishSignOut = useFinishSignOut();
  const [options, setOptions] = useState<{ password: boolean; passkey: boolean; blocked: boolean }>();
  const [loadedError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState<"password" | "passkey">();
  const [error, setError] = useState("");
  const passkey = options?.passkey && browserPasskeys();
  useEffect(() => {
    const controller = new AbortController();
    void api(path, accountDeletionOptionsSchema, { signal: controller.signal }).then(setOptions).catch(() => {
      if (!controller.signal.aborted) setLoadError(true);
    });
    return () => controller.abort();
  }, [attempt]);

  async function remove(method: "password" | "passkey") {
    if (pending || options?.blocked) return;
    setPending(method);
    setError("");
    try {
      if (method === "password") {
        await apiAction(path, jsonPost({ password }));
      } else {
        const result = await passkeyAuth.signIn.passkey({ fetchOptions: { headers: { [deleteAccountPasskeyHeader]: "true" } } });
        if (result.error) throw new ApiError(result.error.status, "code" in result.error ? result.error.code : undefined);
        deleted.parse(result.data);
      }
      await finishSignOut();
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === "LAST_COMMUNITY_OWNER") {
        setOptions((current) => current && { ...current, blocked: true });
      } else if (failure instanceof ApiError && failure.status === 429) {
        setError("Too many attempts. Wait a minute and try again.");
      } else if (method === "passkey") {
        setError("We couldn’t verify your passkey. Try again.");
      } else if (failure instanceof ApiError && failure.code === "INVALID_DELETION_PROOF") {
        setError("That password doesn’t match. Try again.");
      } else {
        setError("We couldn’t delete your account. Try again.");
      }
    } finally {
      setPending(undefined);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password) void remove("password");
  }

  return <ModalDialog wide labelledBy={titleId} onClose={() => { if (!pending) onClose(); }}>
    <h2 id={titleId}>Delete my account?</h2>
    <p>Your profiles, photos, settings, and sign-in details will be deleted from Folkstead.</p>
    <p>Shared posts stay readable as “Deleted member” without links to your profiles. Direct messages stay available to the other person.</p>
    <p>This can’t be undone.</p>
    {!options && !loadedError && <Spinner label="Checking sign-in methods" />}
    {loadedError && <div className="row">
      <InlineError>We couldn’t load your sign-in methods.</InlineError>
      <Button variant="secondary" type="button" onClick={() => { setLoadError(false); setAttempt((value) => value + 1); }}>Retry</Button>
    </div>}
    {options?.blocked && <InlineError>{ownerBlock}</InlineError>}
    {options && !options.blocked && <>
      {options.password && <form id={formId} onSubmit={submit} aria-busy={pending === "password"}>
        <Field label="Current password" controlProps={{ type: "password", autoComplete: "current-password", maxLength: 128,
          required: true, disabled: Boolean(pending), value: password, onChange: (event) => setPassword(event.target.value) }} />
      </form>}
      {!options.password && !passkey && <InlineError>{options.passkey
        ? "Open Folkstead in a browser that supports your passkey to delete your account."
        : "We couldn’t find a sign-in method for this account."}</InlineError>}
    </>}
    <InlineError>{error}</InlineError>
    <div className="row dialog-actions">
      <Button type="button" variant="quiet" disabled={Boolean(pending)} onClick={onClose}>Cancel</Button>
      {options && !options.blocked && options.password && <Button type="submit" form={formId} variant="danger"
        disabled={!password || Boolean(pending)} pending={pending === "password"}>Delete my account</Button>}
      {options && !options.blocked && passkey && <Button type="button" variant={options.password ? "secondary" : "danger"} disabled={Boolean(pending)}
        pending={pending === "passkey"} onClick={() => void remove("passkey")}>Delete with a passkey</Button>}
    </div>
  </ModalDialog>;
}
