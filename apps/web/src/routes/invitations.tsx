import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { FormEvent } from "react";
import {
  invitationSchema,
  invitationsSchema,
  generatedInvitationSchema,
  issueInvitationSchema,
} from "../../../../libs/contracts/src/invitation";
import type { Invitation } from "../../../../libs/contracts/src/invitation";
import type { Community } from "../../../../libs/contracts/src/community";
import { Button, Field, SaveNotice } from "../../../../libs/ui/src/controls";
import { ApiError, api, apiAction, communityPath, jsonPost } from "../api";
import { useAction, useNotice } from "../state";
import { CommunityPreview, communityLogo, Intro } from "./communities";

function label(invitation: Invitation) {
  if (invitation.status !== "pending") return invitation.status;
  if (invitation.deliveryStatus === "failed") return "Delivery failed";
  if (invitation.deliveryStatus === "not_requested") return "Link generated";
  if (invitation.deliveryStatus === "pending") return "Sending";
  return "Pending";
}

interface InvitationList {
  sequence: number;
  rows: Invitation[];
}

function invitationMessage(community: Community, generated: { invitation: Invitation; url: string }) {
  return `You’re invited to join ${community.name} on Folkstead.\n\nJoin: ${generated.url}\n\nThis invitation is for ${generated.invitation.email} and expires ${new Date(generated.invitation.expiresAt).toLocaleDateString()}.`;
}

let invitationRead = 0;

export function requestInvitations(path: string, options?: RequestInit) {
  const sequence = ++invitationRead;
  return { sequence, response: api(path, invitationsSchema, options) };
}

export function InvitationsPage({ community, initial }: { community: Community; initial: InvitationList }) {
  const path = communityPath(community.id) + "/invitations";
  const [email, setEmail] = useState("");
  const [refreshed, setRefreshed] = useState<InvitationList>();
  const [failedRead, setFailedRead] = useState(0);
  const [generated, setGenerated] = useState<{ invitation: Invitation; url: string; readAt: number }>();
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string>();
  // A route read can finish after a mutation has already started a newer list read.
  const current = refreshed && refreshed.sequence > initial.sequence ? refreshed : initial;
  const invitations = current.rows;
  const stale = failedRead > current.sequence;
  const shareable = generated && (current.sequence <= generated.readAt || invitations.some(
    (row) => row.id === generated.invitation.id && row.status === "pending",
  ));
  const message = shareable ? invitationMessage(community, generated) : "";
  let recovery = "";
  if (unconfirmedEmail) {
    if (stale) recovery = "We couldn't confirm the invitation. Refresh invitations to check whether it was created.";
    else if (invitations.some((row) => row.email === unconfirmedEmail && row.status === "pending")) {
      recovery = "An invitation is already pending for this address. Revoke it before generating a replacement.";
    } else recovery = "No pending invitation was found for this address. Try generating it again.";
  }
  const { pending, status, setStatus, run } = useAction();
  const { notice, setNotice } = useNotice();

  async function refresh() {
    const { sequence, response } = requestInvitations(path);
    try {
      setRefreshed({ sequence, rows: await response });
    } catch {
      setFailedRead(sequence);
    }
  }

  async function send(request: () => Promise<Invitation>, update: (invitation: Invitation) => void) {
    setUnconfirmedEmail(undefined);
    setNotice("");
    try {
      const invitation = await request();
      update(invitation);
      setNotice("Invitation sent.");
      await refresh();
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      const message = error.code === "INVITATION_DELIVERY_FAILED"
        ? "We couldn't deliver the invitation. Retry delivery from the invitations list."
        : error.code === "INVITATION_ALREADY_PENDING"
          ? "An invitation is already pending for this address. See the invitations list."
          : error.code === "ALREADY_MEMBER"
            ? "This person already belongs to the community."
            : "";
      if (!message) throw error;
      await refresh();
      setStatus({ message, fields: {} });
    }
  }

  async function generate() {
    if (stale) return;
    setUnconfirmedEmail(undefined);
    setNotice("");
    const result = issueInvitationSchema.safeParse({ email: email.trim() });
    if (!result.success) {
      setStatus({ message: "Check the email address.", fields: { email: ["Enter a valid email address."] } });
      return;
    }
    try {
      const created = await api(path + "/generate", generatedInvitationSchema, jsonPost(result.data));
      setGenerated({ ...created, readAt: invitationRead });
      setEmail("");
      setNotice("Invitation link generated.");
      await refresh();
    } catch (error) {
      if (error instanceof ApiError && error.code === "ALREADY_MEMBER") {
        setStatus({ message: "This person already belongs to the community.", fields: {} });
        return;
      }
      setUnconfirmedEmail(result.data.email);
      await refresh();
    }
  }

  async function copy() {
    if (!message) return;
    setNotice("");
    setStatus({ message: "", fields: {} });
    try {
      await navigator.clipboard.writeText(message);
      setNotice("Invitation copied.");
    } catch {
      setStatus({ message: "Copy failed. Select the invitation message and copy it manually.", fields: {} });
    }
  }

  function issue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (stale) return;
    const result = issueInvitationSchema.safeParse({ email: email.trim() });
    if (!result.success) {
      setStatus({ message: "Check the email address.", fields: { email: ["Enter a valid email address."] } });
      return;
    }
    void run(() => send(
      () => api(path, invitationSchema, jsonPost(result.data)),
      () => setEmail(""),
    ));
  }

  function retry(invitation: Invitation) {
    if (stale) return;
    void run(() => send(
      () => api(path + "/" + invitation.id + "/retry", invitationSchema, { method: "POST" }),
      (replacement) => {
        if (email.trim().toLowerCase() === replacement.email.toLowerCase()) setEmail("");
      },
    ));
  }

  function revoke(invitation: Invitation) {
    if (stale) return;
    void run(async () => {
      setNotice("");
      try {
        await apiAction(path + "/" + invitation.id, { method: "DELETE" });
        setGenerated((link) => link?.invitation.id === invitation.id ? undefined : link);
        if (invitation.email === unconfirmedEmail) setUnconfirmedEmail(undefined);
        setNotice("Invitation revoked.");
      } finally {
        await refresh();
      }
    });
  }

  const emailError = status.fields.email?.[0];
  const errorMessage = status.message || recovery || (stale ? "We couldn't refresh invitations. Please try again." : "");
  return (
    <>
      <div className="row spread">
        <Intro title="Members & Invitations">Invite people to {community.name}.</Intro>
        <Button asChild variant="secondary">
          <Link to="/c/$slug/members" params={{ slug: community.slug }}>View member directory</Link>
        </Button>
      </div>
      <div className="layout">
        <section className="panel form-stack" aria-busy={pending}>
          <form className="form-stack" onSubmit={issue}>
            <Field label="Member’s email address" error={emailError} controlProps={{ name: "email", type: "email", autoComplete: "off", maxLength: 254, required: true, value: email, disabled: pending || stale, onChange: (event) => { setEmail(event.target.value); setUnconfirmedEmail(undefined); } }} />
            <div className="row"><Button type="submit" disabled={pending || stale}>Send invitation</Button><Button type="button" variant="secondary" disabled={pending || stale} onClick={() => void run(generate)}>Generate invite</Button></div>
          </form>
          {message && <div className="form-stack" aria-live="polite">
            <Field as="textarea" label="Invitation message" controlProps={{ readOnly: true, value: message, rows: 5 }} />
            <div className="row"><Button type="button" variant="secondary" onClick={() => void copy()}>Copy invitation</Button><Button type="button" variant="secondary" onClick={() => setGenerated(undefined)}>Dismiss</Button></div>
          </div>}
          <hr className="rule" />
          <h2>Invitations</h2>
          {invitations.length ? (
            <ul className="invitation-list">
              {invitations.map((invitation) => (
                <li key={invitation.id} className="invitation-row">
                  <div className="row spread"><span>{invitation.email}</span><span className="chip invitation-status">{label(invitation)}</span></div>
                  {invitation.status === "pending" && <div className="row">
                    {invitation.deliveryStatus === "failed" && <Button type="button" variant="secondary" disabled={pending || stale} onClick={() => retry(invitation)}>Retry delivery<span className="sr-only"> to {invitation.email}</span></Button>}
                    <Button type="button" variant="secondary" disabled={pending || stale} onClick={() => revoke(invitation)}>Revoke<span className="sr-only"> invitation for {invitation.email}</span></Button>
                  </div>}
                </li>
              ))}
            </ul>
          ) : <p className="hint">No invitations yet.</p>}
          {errorMessage && <p className="error" role="alert">{errorMessage}</p>}
          {stale && <Button type="button" variant="secondary" disabled={pending} onClick={() => void run(refresh)}>Refresh invitations</Button>}
          <SaveNotice>{notice}</SaveNotice>
          <p className="hint">Only invited people can join. Only active members can read community conversations.</p>
        </section>
        <CommunityPreview name={community.name} purpose={community.purpose} theme={community.theme} logo={communityLogo(community)} />
      </div>
    </>
  );
}
