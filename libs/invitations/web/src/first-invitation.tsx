import { useContext, useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { z } from "zod";
import type { Community } from "@folkstead/contracts/community";
import { Button, Field, InlineError } from "@folkstead/ui/controls";
import { usePhone } from "@folkstead/ui/media-query";
import { generatedInvitationSchema, invitationsSchema, issueInvitationSchema } from "#invitations/contracts";
import { accessDenied, api, ApiError, communityPath, jsonPost, NoticeContext, useAction } from "#platform/web";
import { InvitationHandoff, invitationTextHandoff } from "./invitation-handoff";
import { invitationMessage } from "./invitations-page";

// The link is shown only when it is made, so this tab keeps it until the owner moves on or signs out.
const prefix = "folkstead:setup-invitation:";
type Generated = z.infer<typeof generatedInvitationSchema>;

const storageKey = (accountId: string, community: Community) => prefix + JSON.stringify([accountId, community.id]);

function readGenerated(key: string): Generated | undefined {
  try {
    const stored = sessionStorage.getItem(key);
    return stored ? generatedInvitationSchema.parse(JSON.parse(stored)) : undefined;
  } catch {
    return undefined;
  }
}

export function clearSetupInvitation(accountId: string, community: Community) {
  try {
    sessionStorage.removeItem(storageKey(accountId, community));
  } catch {
    // Without storage there was nothing to keep.
  }
}

export function clearSetupInvitations() {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(prefix)) sessionStorage.removeItem(key);
  } catch {
    // Without storage there was nothing to keep.
  }
}

/** Setup's first invitation: a link the owner sends from their own device. Folkstead sends nothing. */
export function FirstInvitation({ accountId, community, actions, onAccessDenied }: {
  accountId: string;
  community: Community;
  actions: (state: { primary?: ReactNode; ready?: "secondary"; dirty?: boolean }) => ReactNode;
  onAccessDenied: () => Promise<void>;
}) {
  const key = storageKey(accountId, community);
  const path = communityPath(community.id) + "/invitations";
  const [generated, setGenerated] = useState(() => readGenerated(key));
  const [email, setEmail] = useState("");
  const { pending, status, setStatus, run } = useAction();
  const notice = useContext(NoticeContext);
  const handoff = invitationTextHandoff(usePhone());
  const restored = generated?.invitation.id;

  // A link revoked or used since it was made is no longer worth offering. A failed check leaves it in place.
  useEffect(() => {
    if (!restored) return;
    const controller = new AbortController();
    api(path, invitationsSchema, { signal: controller.signal, cache: "no-store" }).then((rows) => {
      if (controller.signal.aborted || rows.some((row) => row.id === restored && row.status === "pending")) return;
      sessionStorage.removeItem(key);
      setGenerated(undefined);
    }, () => undefined);
    return () => controller.abort();
  }, [key, path, restored]);

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const result = issueInvitationSchema.safeParse({ email: email.trim() });
    if (!result.success) {
      setStatus({ message: "", fields: { email: ["Enter a valid email address."] } });
      return;
    }
    void run(async () => {
      try {
        const created = await api(path + "/generate", generatedInvitationSchema, jsonPost(result.data));
        try {
          sessionStorage.setItem(key, JSON.stringify(created));
        } catch {
          // The link stays on this page.
        }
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
    <InvitationHandoff message={invitationMessage(community, generated)} expiresAt={generated.invitation.expiresAt}
      handoff={handoff} disabled={false} setNotice={notice} />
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
    {actions({ dirty: email !== "", primary: <Button type="submit" pending={pending} disabled={pending}>Create invitation link</Button> })}
  </form>;
}
