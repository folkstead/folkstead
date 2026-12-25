import { useContext, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { z } from "zod";
import type { Community } from "@folkstead/contracts/community";
import { Button, Field, InlineError } from "@folkstead/ui/controls";
import { usePhone } from "@folkstead/ui/media-query";
import { generatedInvitationSchema, invitationsSchema, issueInvitationSchema } from "#invitations/contracts";
import { accessDenied, accountScopedStorageKey, api, ApiError, communityPath, jsonPost, NoticeContext, sessionSchema, useAction } from "#platform/web";
import { InvitationHandoff, invitationTextHandoff } from "./invitation-handoff";
import { invitationMessage } from "./invitations-page";

// The link is shown only when it is made, so this tab keeps it until the owner moves on, leaves the community or signs out.
const name = "setup-invitation:";
type Generated = z.infer<typeof generatedInvitationSchema>;

const storageKey = (accountId: string, communityId: string) => accountScopedStorageKey(accountId, name + communityId);

function readGenerated(key: string): Generated | undefined {
  try {
    const stored = sessionStorage.getItem(key);
    return stored ? generatedInvitationSchema.parse(JSON.parse(stored)) : undefined;
  } catch {
    return undefined;
  }
}

export function clearSetupInvitation(accountId: string, communityId: string) {
  try {
    sessionStorage.removeItem(storageKey(accountId, communityId));
  } catch {
    // Without storage there was nothing to keep.
  }
}

/** Keeps only this account's link for the open community. Other accounts' keys go with any answer from the server. */
export function clearOtherSetupInvitations(accountId: string, communityId: string | undefined) {
  if (communityId === undefined) return;
  const all = storageKey(accountId, "");
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(all) && key !== storageKey(accountId, communityId)) sessionStorage.removeItem(key);
    }
  } catch {
    // Without storage there was nothing to keep.
  }
}

/**
 * For a page that reads nothing of its own: asks who is signed in, only while this tab holds a link, so one left by an
 * account that signed out or was switched in another tab goes. A failed check says nothing, and keeps the link.
 */
export async function checkSetupInvitations(signal: AbortSignal) {
  const held = () => {
    try {
      return Object.keys(sessionStorage).filter((key) => key.startsWith("folkstead:account:") && key.includes(":" + name));
    } catch {
      return [];
    }
  };
  if (held().length === 0) return;
  let accountId: string | undefined;
  try {
    ({ id: accountId } = await api("/api/session", sessionSchema, { signal, cache: "no-store" }));
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) return;
  }
  if (signal.aborted) return;
  try {
    for (const key of held()) {
      if (accountId === undefined || !key.startsWith(storageKey(accountId, ""))) sessionStorage.removeItem(key);
    }
  } catch {
    // Without storage there was nothing to keep.
  }
}

/** Setup's first invitation: a link the owner sends from their own device. Folkstead sends nothing. */
export function FirstInvitation({ accountId, community, actions, onAccessDenied }: {
  accountId: string;
  community: Community;
  actions: (state: { primary?: ReactNode; ready?: "secondary"; dirty?: boolean; pending?: boolean }) => ReactNode;
  onAccessDenied: () => Promise<void>;
}) {
  const key = storageKey(accountId, community.id);
  const path = communityPath(community.id) + "/invitations";
  const [generated, setGenerated] = useState(() => readGenerated(key));
  const [email, setEmail] = useState("");
  const { pending, status, setStatus, run } = useAction();
  const notice = useContext(NoticeContext);
  const handoff = invitationTextHandoff(usePhone());
  const restored = generated?.invitation.id;
  const result = useRef<HTMLDivElement>(null);
  const justMade = useRef(false);

  // The form and its button go away with a new link, so its heading takes the focus.
  useEffect(() => {
    if (!generated || !justMade.current) return;
    justMade.current = false;
    result.current?.querySelector("h2")?.focus();
  }, [generated]);

  // A link revoked or used since it was made is no longer worth offering. A failed check leaves it in place.
  useEffect(() => {
    if (!restored) return;
    const controller = new AbortController();
    api(path, invitationsSchema, { signal: controller.signal, cache: "no-store" }).then((rows) => {
      if (controller.signal.aborted || rows.some((row) => row.id === restored && row.status === "pending")) return;
      clearSetupInvitation(accountId, community.id);
      setGenerated(undefined);
    }, () => undefined);
    return () => controller.abort();
  }, [accountId, community.id, path, restored]);

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const input = issueInvitationSchema.safeParse({ email: email.trim() });
    if (!input.success) {
      setStatus({ message: "", fields: { email: ["Enter a valid email address."] } });
      return;
    }
    void run(async (isCurrent) => {
      try {
        const created = await api(path + "/generate", generatedInvitationSchema, jsonPost(input.data));
        // Leaving or signing out while the link was made: nothing is kept or announced.
        if (!isCurrent()) return;
        try {
          sessionStorage.setItem(key, JSON.stringify(created));
        } catch {
          // The link stays on this page.
        }
        justMade.current = true;
        setGenerated(created);
        notice("Invitation link generated.");
      } catch (error) {
        if (accessDenied(error)) return onAccessDenied();
        if (!(error instanceof ApiError)) throw error;
        if (error.fieldErrors.email?.length) setStatus({ message: "", fields: error.fieldErrors });
        else if (error.code === "ALREADY_MEMBER") setStatus({ message: "This person already belongs to the community.", fields: {} });
        else if (error.code === "INVITATION_ALREADY_PENDING") {
          setStatus({ message: "An invitation is already pending for this address. Revoke it in Members & Invitations to make a new link.", fields: {} });
        } else throw error;
      }
    }, "We couldn’t confirm the invitation. Try again, or check Members & Invitations.");
  }

  if (generated) return <>
    <div ref={result}>
      <InvitationHandoff message={invitationMessage(community, generated)} expiresAt={generated.invitation.expiresAt}
        handoff={handoff} disabled={false} setNotice={notice} heading="h2" />
    </div>
    <p className="hint">Continue when you’re done with the link.</p>
    {actions({ ready: "secondary" })}
  </>;

  return <form className="form-stack" noValidate onSubmit={create} data-release-editing={email !== "" || pending || undefined}>
    <Field label="Their email address" hint="The person you’re inviting, not you." error={status.fields.email?.[0]}
      controlProps={{ name: "email", type: "email", autoComplete: "off", maxLength: 254, required: true, value: email, disabled: pending,
        onChange: (event) => {
          setEmail(event.target.value);
          if (status.fields.email) setStatus({ message: "", fields: {} });
        } }} />
    <p><strong>Text or copy it myself</strong><br /><span className="hint">Create a link and send it from your phone. Folkstead won’t send an email.</span></p>
    <InlineError>{status.message}</InlineError>
    {actions({ pending, dirty: email !== "", primary: <Button type="submit" pending={pending} disabled={pending}>Create invitation link</Button> })}
  </form>;
}
