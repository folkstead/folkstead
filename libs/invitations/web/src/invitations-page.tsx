import { useRouter } from "@tanstack/react-router";
import { useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  addMemberDirectlySchema,
  boundInvitationSchema,
  directMemberLinkSchema,
  invitationsSchema,
  generatedInvitationSchema,
  generatedUnboundInvitationSchema,
  issueInvitationSchema,
} from "#invitations/contracts";
import type { BoundInvitation, Invitation } from "#invitations/contracts";
import { hasAdminPermission } from "@folkstead/contracts/community";
import type { Community } from "@folkstead/contracts/community";
import { Button, Chip, Field, InlineError, SectionHeading } from "@folkstead/ui/controls";
import { usePhone } from "@folkstead/ui/media-query";
import { accessDenied, api, apiAction, ApiError, communityLogo, communityPath, CommunityPreview, isNative, jsonPost, urls, useAction } from "#platform/web";
import { InvitationHandoff, invitationTextHandoff } from "./invitation-handoff";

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
  const { pathname, search, port, hostname } = new URL(url);
  if (isNative) return urls.share(pathname + search);
  if (hostname === "127.0.0.1" && location.port === port
    && (location.hostname === "localhost" || location.hostname.endsWith(".ts.net"))) {
    return location.origin + pathname + search;
  }
  return url;
}

export function invitationMessage(community: Community, generated: { invitation: Invitation; url: string }) {
  const expires = new Date(generated.invitation.expiresAt).toLocaleDateString();
  const detail = generated.invitation.email === null
    ? `This invitation can be used once and expires ${expires}.`
    : `This invitation is for ${generated.invitation.email} and expires ${expires}.`;
  return `You’re invited to join ${community.name} on Folkstead.\n\nJoin: ${shareInvitationUrl(generated.url)}\n\n${detail}`;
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
  const [delivery, setDelivery] = useState<"self" | "email">("self");
  const handoff = invitationTextHandoff(usePhone());
  const [refreshed, setRefreshed] = useState<InvitationList>();
  const [failedRead, setFailedRead] = useState(0);
  const [generated, setGenerated] = useState<{ invitation: Invitation; url: string; readAt: number; direct?: { displayName: string; nameTaken: boolean } }>();
  const [recipientLabel, setRecipientLabel] = useState("");
  const [operationId, setOperationId] = useState(() => crypto.randomUUID());
  const [memberName, setMemberName] = useState("");
  const [memberOperationId, setMemberOperationId] = useState(() => crypto.randomUUID());
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string>();
  const [confirmation, setConfirmation] = useState<string>();
  const confirmationId = useId();
  const invitationHeading = useRef<HTMLHeadingElement>(null);
  const revokeTrigger = useRef<HTMLButtonElement | null>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  // A route read can finish after a mutation has already started a newer list read.
  const current = refreshed && refreshed.sequence > initial.sequence ? refreshed : initial;
  const invitations = current.rows;
  const stale = failedRead > current.sequence;
  const shareable = generated && (current.sequence <= generated.readAt || invitations.some(
    (row) => row.id === generated.invitation.id && row.status === "pending",
  ));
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

  async function send(request: () => Promise<BoundInvitation>, update: (invitation: BoundInvitation) => void) {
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
      if (error.fieldErrors.email?.length) {
        setStatus({ message: "", fields: error.fieldErrors });
        return;
      }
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

  async function generate(input: { email: string }) {
    if (stale) return;
    setUnconfirmedEmail(undefined);
    setNotice("");
    try {
      const created = await api(path + "/generate", generatedInvitationSchema, jsonPost(input));
      setGenerated({ ...created, readAt: invitationRead });
      setEmail("");
      setNotice("Invitation link generated.");
      await refresh();
    } catch (error) {
      if (accessDenied(error)) {
        await router.invalidate();
        throw error;
      }
      if (error instanceof ApiError && error.fieldErrors.email?.length) {
        setStatus({ message: "", fields: error.fieldErrors });
        return;
      }
      if (error instanceof ApiError && error.code === "ALREADY_MEMBER") {
        setStatus({ message: "This person already belongs to the community.", fields: {} });
        return;
      }
      setUnconfirmedEmail(input.email);
      await refresh();
    }
  }

  function generateWithoutEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (stale) return;
    void run(async () => {
      setUnconfirmedEmail(undefined);
      setNotice("");
      const input = { operationId, ...(recipientLabel.trim() ? { recipientLabel: recipientLabel.trim() } : {}) };
      try {
        const created = await api(path + "/generate-unbound", generatedUnboundInvitationSchema, jsonPost(input));
        setRecipientLabel("");
        setOperationId(crypto.randomUUID());
        if (created.url) {
          setGenerated({ invitation: created.invitation, url: created.url, readAt: invitationRead });
          setNotice("Invitation link generated.");
        } else {
          setStatus({ message: "The invitation already exists. Revoke it before generating a replacement link.", fields: {} });
        }
      } finally {
        await refresh();
      }
    });
  }

  function addMemberDirectly(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (stale) return;
    const result = addMemberDirectlySchema.safeParse({ operationId: memberOperationId, displayName: memberName });
    if (!result.success) {
      setStatus({ message: "", fields: { memberName: ["Enter a name."] } });
      return;
    }
    void run(async () => {
      setUnconfirmedEmail(undefined);
      setNotice("");
      try {
        const created = await api(path + "/direct-member", directMemberLinkSchema, jsonPost(result.data));
        setMemberName("");
        setMemberOperationId(crypto.randomUUID());
        if (created.url) {
          setGenerated({
            invitation: created.invitation, url: created.url, readAt: invitationRead,
            direct: { displayName: result.data.displayName, nameTaken: created.nameTaken },
          });
          setNotice("Link created.");
        } else {
          setStatus({ message: "A link for " + result.data.displayName + " already exists. Revoke it before creating a replacement.", fields: {} });
        }
      } catch (error) {
        const disabled = error instanceof ApiError && error.code === "UNBOUND_INVITATIONS_DISABLED";
        // The owner may have changed this permission or the joining requirement since the page loaded.
        if (disabled || accessDenied(error)) await router.invalidate();
        if (!disabled) throw error;
        setStatus({ message: "This community now requires a verified email. Send an email invitation instead.", fields: {} });
      } finally {
        await refresh();
      }
    });
  }

  function issue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (stale) return;
    const result = issueInvitationSchema.safeParse({ email: email.trim() });
    if (!result.success) {
      setStatus({ message: "Check the email address.", fields: { email: ["Enter a valid email address."] } });
      return;
    }
    if (delivery === "self") {
      void run(() => generate(result.data));
      return;
    }
    void run(() => send(
      () => api(path, boundInvitationSchema, jsonPost(result.data)),
      () => setEmail(""),
    ));
  }

  function retry(invitation: Invitation) {
    if (stale) return;
    void run(() => send(
      () => api(path + "/" + invitation.id + "/retry", boundInvitationSchema, { method: "POST" }),
      (replacement) => {
        if (email.trim().toLowerCase() === replacement.email.toLowerCase()) setEmail("");
      },
    ));
  }

  function revoke(invitation: Invitation) {
    if (pending || stale || confirmation !== invitation.id || invitation.status !== "pending") return;
    // A completed revocation removes the row's action. Focus the list's stable heading.
    invitationHeading.current?.focus();
    void run(async () => {
      setNotice("");
      try {
        await apiAction(path + "/" + invitation.id, { method: "DELETE" });
        setConfirmation(undefined);
        setGenerated((link) => link?.invitation.id === invitation.id ? undefined : link);
        if (invitation.email === unconfirmedEmail) setUnconfirmedEmail(undefined);
        setNotice("Invitation revoked.");
      } finally {
        await refresh();
      }
    });
  }

  const emailError = status.fields.email?.[0];
  const shareLink = shareable && <div className="form-stack">
    {generated.direct?.nameTaken && <p>Someone in this community already uses the name “{generated.direct.displayName}”. The person you’re adding will need to choose a different name to join.</p>}
    <InvitationHandoff key={generated.invitation.id} message={invitationMessage(community, generated)}
      expiresAt={generated.invitation.expiresAt} handoff={handoff} disabled={pending || stale}
      dismiss={() => setGenerated(undefined)} setNotice={setNotice} />
  </div>;
  const errorMessage = status.message || recovery || (stale ? "We couldn't refresh invitations. Please try again." : "");
  return (
    <>
      <div className="layout invitation-layout">
        <section className="panel form-stack" aria-busy={pending}>
          <SectionHeading><h2>Invite People</h2></SectionHeading>
          <form className="form-stack" data-release-editing={email !== "" || pending || undefined} onSubmit={issue}>
            <Field label="Their email address" hint="The person you’re inviting, not you." error={emailError}
              controlProps={{ name: "email", type: "email", autoComplete: "off", maxLength: 254, required: true, value: email,
                disabled: pending || stale, onChange: (event) => {
                  setEmail(event.target.value);
                  setUnconfirmedEmail(undefined);
                  if (emailError) setStatus({ message: "", fields: {} });
                } }} />
            <fieldset className="invitation-delivery form-stack" disabled={pending || stale}>
              <legend>How should they get it?</legend>
              <label>
                <input type="radio" name="delivery" value="self" checked={delivery === "self"} onChange={() => setDelivery("self")} />
                <span><strong>Text or copy it myself</strong><span className="meta">{handoff
                  ? "Create a link. You send it from your phone." : "Create a link. You copy and send it."}</span></span>
              </label>
              <label>
                <input type="radio" name="delivery" value="email" checked={delivery === "email"} onChange={() => setDelivery("email")} />
                <span><strong>Email it for me</strong><span className="meta">Folkstead emails the invitation to them.</span></span>
              </label>
            </fieldset>
            <div><Button type="submit" disabled={pending || stale}>{delivery === "self" ? "Create invitation link" : "Send email invitation"}</Button></div>
          </form>
          {community.emailPolicy === "no-email-required" && <form className="form-stack" onSubmit={generateWithoutEmail}
            data-release-editing={recipientLabel !== "" || pending || undefined}>
            <hr className="rule" />
            <p>Anyone who receives this link can use it once. Share it only with the person you’re inviting.</p>
            <Field label="Private recipient label (optional)" hint="Only invitation admins in this community can see it."
              error={status.fields.recipientLabel?.[0]} controlProps={{ value: recipientLabel, maxLength: 80, disabled: pending || stale,
                onChange: (event) => { setRecipientLabel(event.target.value); setOperationId(crypto.randomUUID()); } }} />
            <div><Button type="submit" variant="secondary" disabled={pending || stale}>Generate link without email</Button></div>
          </form>}
          {!generated?.direct && shareLink}
          {hasAdminPermission(community.membership, "addMembers") && <>
            <hr className="rule" />
            <SectionHeading><h2>Add a Member Directly</h2></SectionHeading>
            {community.emailPolicy === "no-email-required" ? <form className="form-stack" onSubmit={addMemberDirectly}
              data-release-editing={memberName !== "" || pending || undefined}>
              <p>Enter a name and share the link privately. It works once and expires in 7 days. The person chooses their own username and password.</p>
              <Field label="Display name" hint="They can change this name when they join." error={status.fields.memberName?.[0] ?? status.fields.displayName?.[0]}
                controlProps={{ value: memberName, maxLength: 60, autoComplete: "off", required: true, disabled: pending || stale,
                  onChange: (event) => { setMemberName(event.target.value); setMemberOperationId(crypto.randomUUID()); } }} />
              <div><Button type="submit" variant="secondary" disabled={pending || stale}>Create link</Button></div>
            </form> : <p>This community requires a verified email, so members can’t be added directly. Send an email invitation instead.</p>}
          </>}
          {generated?.direct && shareLink}
          <hr className="rule" />
          <SectionHeading><h2 ref={invitationHeading} tabIndex={-1}>Invitations</h2></SectionHeading>
          {invitations.length ? (
            <ul className="item-rows member-rows">
              {invitations.map((invitation) => {
                const recipient = invitation.email === null ? invitation.recipientLabel : invitation.email;
                return (
                  <li key={invitation.id}>
                    <div className="member-row">
                      <div className="member-row-identity"><div className="stack-tight">
                        <strong className="item-title">{recipient ?? "Invitation link"}</strong>
                        {invitation.status === "pending" && <span className="meta">Expires <time dateTime={invitation.expiresAt}>{new Date(invitation.expiresAt).toLocaleDateString(undefined, { dateStyle: "medium" })}</time></span>}
                        {invitation.status === "pending" && invitation.deliveryStatus === "not_requested" && <span className="meta">Folkstead didn’t send this one.</span>}
                      </div></div>
                      <div className="member-row-actions">
                        <Chip tone={tone(invitation)}>{label(invitation)}</Chip>
                        {invitation.status === "pending" && <>
                          {invitation.deliveryStatus === "failed" && <Button type="button" variant="secondary" disabled={pending || stale} onClick={() => retry(invitation)}>Retry delivery<span className="sr-only"> to {invitation.email}</span></Button>}
                          <Button type="button" variant="danger" disabled={pending || stale} aria-expanded={confirmation === invitation.id}
                            aria-controls={confirmation === invitation.id ? confirmationId : undefined}
                            onClick={(event) => {
                              revokeTrigger.current = event.currentTarget;
                              setConfirmation(confirmation === invitation.id ? undefined : invitation.id);
                            }}>Revoke<span className="sr-only">{recipient ? " invitation for " + recipient : " invitation link"}</span></Button>
                        </>}
                      </div>
                    </div>
                    {invitation.status === "pending" && confirmation === invitation.id && <div className="confirm-inset" id={confirmationId}>
                      <p id={confirmationId + "-copy"}>{recipient ? "Revoke the invitation for " + recipient + "?" : "Revoke this invitation?"} Its link will stop working.</p>
                      <div className="row">
                        <Button type="button" variant="danger" aria-describedby={confirmationId + "-copy"} disabled={pending || stale} onClick={() => revoke(invitation)}>Confirm revocation</Button>
                        <Button type="button" variant="quiet" aria-describedby={confirmationId + "-copy"} disabled={pending} autoFocus onClick={() => {
                          setConfirmation(undefined);
                          (stale ? refreshButton : revokeTrigger).current?.focus();
                        }}>Cancel</Button>
                      </div>
                    </div>}
                  </li>
                );
              })}
            </ul>
          ) : <p className="hint">No invitations yet.</p>}
          <InlineError>{errorMessage}</InlineError>
          {stale && <Button ref={refreshButton} type="button" variant="secondary" disabled={pending} onClick={() => void run(refresh)}>Refresh invitations</Button>}
          <p>Only invited people can join. Only active members can read community discussions.</p>
        </section>
        <CommunityPreview name={community.name} purpose={community.purpose} theme={community.theme} logo={communityLogo(community)} />
      </div>
    </>
  );
}
