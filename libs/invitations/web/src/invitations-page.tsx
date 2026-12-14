import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import type { FormEvent } from "react";
import {
  invitationSchema,
  invitationsSchema,
  generatedInvitationSchema,
  issueInvitationSchema,
} from "#invitations/contracts";
import type { Invitation } from "#invitations/contracts";
import type { Community } from "@folkstead/contracts/community";
import { Button, Chip, Field, InlineError } from "@folkstead/ui/controls";
import { accessDenied, api, apiAction, ApiError, communityLogo, communityPath, CommunityPreview, isNative, jsonPost, urls, useAction } from "#platform/web";

function tone(invitation: Invitation) {
  if (invitation.status === "accepted") return "success";
  if (invitation.status === "pending" && invitation.deliveryStatus === "failed") return "danger";
  return undefined;
}

function label(invitation: Invitation) {
  switch (invitation.status) {
    case "accepted": return "Accepted";
    case "revoked": return "Revoked";
    case "expired": return "Expired";
    case "pending": break;
  }
  if (invitation.deliveryStatus === "failed") return "Delivery failed";
  if (invitation.deliveryStatus === "not_requested") return "Link generated";
  if (invitation.deliveryStatus === "pending") return "Sending";
  return "Pending";
}

interface InvitationList {
  sequence: number;
  rows: Invitation[];
}

/** The app is not served from the website's origin, so a link made for people to open elsewhere points at the website. */
export function shareInvitationUrl(url: string) {
  if (!isNative) return url;
  const { pathname, search } = new URL(url);
  return urls.share(pathname + search);
}

function invitationMessage(community: Community, generated: { invitation: Invitation; url: string }) {
  return `You’re invited to join ${community.name} on Folkstead.\n\nJoin: ${shareInvitationUrl(generated.url)}\n\nThis invitation is for ${generated.invitation.email} and expires ${new Date(generated.invitation.expiresAt).toLocaleDateString()}.`;
}

let invitationRead = 0;

export function requestInvitations(path: string, options?: RequestInit) {
  const sequence = ++invitationRead;
  return { sequence, response: api(path, invitationsSchema, options) };
}

export function InvitationsPage({ community, initial, setNotice }: {
  community: Community;
  initial: InvitationList;
  setNotice: (notice: string) => void;
}) {
  const router = useRouter();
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

  async function refresh() {
    const { sequence, response } = requestInvitations(path);
    try {
      setRefreshed({ sequence, rows: await response });
    } catch (error) {
      setFailedRead(sequence);
      if (accessDenied(error)) await router.invalidate();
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
      if (accessDenied(error)) await router.invalidate();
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
      <div className="layout">
        <section className="panel form-stack" aria-busy={pending}>
          <h2>Invite People</h2>
          <form className="form-stack" data-release-editing={email !== "" || pending || undefined} onSubmit={issue}>
            <Field label="Member’s email address" error={emailError} controlProps={{ name: "email", type: "email", autoComplete: "off", maxLength: 254, required: true, value: email, disabled: pending || stale, onChange: (event) => { setEmail(event.target.value); setUnconfirmedEmail(undefined); } }} />
            <div className="row"><Button type="submit" disabled={pending || stale}>Send invitation</Button><Button type="button" variant="secondary" disabled={pending || stale} onClick={() => void run(generate)}>Generate invite</Button></div>
          </form>
          {message && <div className="form-stack" aria-live="polite">
            <Field as="textarea" label="Invitation message" controlProps={{ readOnly: true, value: message, rows: 5 }} />
            <div className="row"><Button type="button" variant="secondary" onClick={() => void copy()}>Copy invitation</Button><Button type="button" variant="quiet" onClick={() => setGenerated(undefined)}>Dismiss</Button></div>
          </div>}
          <hr className="rule" />
          <h2>Invitations</h2>
          {invitations.length ? (
            <ul className="item-rows member-rows">
              {invitations.map((invitation) => (
                <li key={invitation.id}>
                  <div className="member-row">
                    <div className="member-row-identity"><div className="stack-tight">
                      <strong>{invitation.email}</strong>
                      {invitation.status === "pending" && <span className="hint">Expires {new Date(invitation.expiresAt).toLocaleDateString(undefined, { dateStyle: "medium" })}</span>}
                    </div></div>
                    <div className="member-row-actions">
                      <Chip tone={tone(invitation)}>{label(invitation)}</Chip>
                      {invitation.status === "pending" && <>
                        {invitation.deliveryStatus === "failed" && <Button type="button" variant="secondary" disabled={pending || stale} onClick={() => retry(invitation)}>Retry delivery<span className="sr-only"> to {invitation.email}</span></Button>}
                        <Button type="button" variant="danger" disabled={pending || stale} onClick={() => revoke(invitation)}>Revoke<span className="sr-only"> invitation for {invitation.email}</span></Button>
                      </>}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="hint">No invitations yet.</p>}
          <InlineError>{errorMessage}</InlineError>
          {stale && <Button type="button" variant="secondary" disabled={pending} onClick={() => void run(refresh)}>Refresh invitations</Button>}
          <p className="hint">Only invited people can join. Only active members can read community discussions.</p>
        </section>
        <CommunityPreview name={community.name} purpose={community.purpose} theme={community.theme} logo={communityLogo(community)} />
      </div>
    </>
  );
}
