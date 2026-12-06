import { useState } from "react";
import type { FormEvent } from "react";
import {
  invitationSchema,
  invitationsSchema,
  issueInvitationSchema,
} from "../../../../libs/contracts/src/invitation";
import type { Invitation } from "../../../../libs/contracts/src/invitation";
import type { Community } from "../../../../libs/contracts/src/community";
import { Button, Input, SaveNotice } from "../../../../libs/ui/src/controls";
import { ApiError, api, apiAction, communityPath, jsonPost } from "../api";
import { useAction, useNotice } from "../state";
import { CommunityPreview, communityLogo, Intro } from "./communities";

function label(invitation: Invitation) {
  if (invitation.status !== "pending") return invitation.status;
  if (invitation.deliveryStatus === "failed") return "Delivery failed";
  if (invitation.deliveryStatus === "pending") return "Sending";
  return "Pending";
}

export function InvitationsPage({ community, initial }: { community: Community; initial: Invitation[] }) {
  const path = communityPath(community.id) + "/invitations";
  const [email, setEmail] = useState("");
  const [invitations, setInvitations] = useState(initial);
  const [stale, setStale] = useState(false);
  const { pending, status, setStatus, run } = useAction();
  const { notice, setNotice } = useNotice();

  async function refresh() {
    setInvitations(await api(path, invitationsSchema));
    setStale(false);
  }

  async function send(request: () => Promise<Invitation>, update: (invitation: Invitation) => void) {
    setNotice("");
    try {
      const invitation = await request();
      update(invitation);
      setNotice("Invitation sent.");
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      const message = error.code === "INVITATION_DELIVERY_FAILED"
        ? "We couldn't deliver the invitation. Retry delivery from the invitations list."
        : error.code === "INVITATION_ALREADY_PENDING"
          ? "An invitation is already pending for this address. See the invitations list."
          : "";
      if (!message) throw error;
      try {
        await refresh();
      } catch {
        setStale(true);
      }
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
      (invitation) => {
        setInvitations((rows) => [invitation, ...rows]);
        setEmail("");
      },
    ));
  }

  function retry(invitation: Invitation) {
    if (stale) return;
    void run(() => send(
      () => api(path + "/" + invitation.id + "/retry", invitationSchema, { method: "POST" }),
      (replacement) => {
        setInvitations((rows) => [
          replacement,
          ...rows.map<Invitation>((row) => row.id === invitation.id ? { ...row, status: "revoked" } : row),
        ]);
        if (email.trim().toLowerCase() === replacement.email.toLowerCase()) setEmail("");
      },
    ));
  }

  function revoke(invitation: Invitation) {
    if (stale) return;
    void run(async () => {
      setNotice("");
      await apiAction(path + "/" + invitation.id, { method: "DELETE" });
      setInvitations((rows) => rows.map((row) => row.id === invitation.id ? { ...row, status: "revoked" } : row));
      setNotice("Invitation revoked.");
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
            <label>Member’s email address
              <Input name="email" type="email" autoComplete="off" maxLength={254} required value={email} disabled={pending || stale} onChange={(event) => setEmail(event.target.value)} aria-invalid={!!emailError} aria-describedby={emailError ? "invite-email-error" : undefined} />
              {emailError && <span className="error" id="invite-email-error">{emailError}</span>}
            </label>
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
          {status.message && <p className="error" role="alert">{status.message}</p>}
          {stale && <Button type="button" variant="secondary" disabled={pending} onClick={() => void run(refresh)}>Refresh invitations</Button>}
          <SaveNotice>{notice}</SaveNotice>
          <p className="hint">Only invited people can join and read conversations.</p>
        </section>
        <CommunityPreview name={community.name} purpose={community.purpose} theme={community.theme} logo={communityLogo(community)} />
      </div>
    </>
  );
}
