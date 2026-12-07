import { useState } from "react";
import type { FormEvent } from "react";
import {
  invitationSchema,
  invitationsSchema,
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
  if (invitation.deliveryStatus === "pending") return "Sending";
  return "Pending";
}

interface InvitationList {
  sequence: number;
  rows: Invitation[];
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
  // A route read can finish after a mutation has already started a newer list read.
  const current = refreshed && refreshed.sequence > initial.sequence ? refreshed : initial;
  const invitations = current.rows;
  const stale = failedRead > current.sequence;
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
      await apiAction(path + "/" + invitation.id, { method: "DELETE" });
      setNotice("Invitation revoked.");
      await refresh();
    });
  }

  const emailError = status.fields.email?.[0];
  return (
    <>
      <Intro label="Invitations" title="Good company starts with an invitation.">
        Invite people to {community.name}.
      </Intro>
      <div className="layout">
        <section className="panel form-stack" aria-busy={pending}>
          <form className="form-stack" onSubmit={issue}>
            <Field label="Member’s email address" error={emailError} controlProps={{ name: "email", type: "email", autoComplete: "off", maxLength: 254, required: true, value: email, disabled: pending || stale, onChange: (event) => setEmail(event.target.value) }} />
            <div><Button type="submit" disabled={pending || stale}>Send invitation</Button></div>
          </form>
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
          {(status.message || stale) && <p className="error" role="alert">{status.message || "We couldn't refresh invitations. Please try again."}</p>}
          {stale && <Button type="button" variant="secondary" disabled={pending} onClick={() => void run(refresh)}>Refresh invitations</Button>}
          <SaveNotice>{notice}</SaveNotice>
          <p className="hint">Only invited people can join and read conversations.</p>
        </section>
        <CommunityPreview name={community.name} purpose={community.purpose} theme={community.theme} logo={communityLogo(community)} />
      </div>
    </>
  );
}
