import { useRouter } from "@tanstack/react-router";
import { useCallback, useRef, useState } from "react";
import type { ReactNode } from "react";
import { memberAccessEntrySchema, memberAccessListSchema, memberRemovalReasonLabels, removeMembershipSchema } from "#members/contracts";
import type { MemberAccessEntry, MemberAccessList, MemberRemovalReason } from "#members/contracts";
import { hasAdminPermission } from "@folkstead/contracts/community";
import type { Community } from "@folkstead/contracts/community";
import { communityPasswordResetLinkSchema } from "@folkstead/contracts/account";
import { Button, Chip, Field, InlineError, SectionHeading, Segmented, Select } from "@folkstead/ui/controls";
import { accessDenied, api, apiAction, ApiError, communityPath, isNative, jsonPost, useAction } from "#platform/web";
import { MemberReminderActions } from "./member-reminder-actions";

type AccessFilter = "active" | "admins" | "suspended";
type AccessSnapshot = MemberAccessList & { sequence: number };
type AccessRow = MemberAccessList["members"][number];
type MemberAction = "appoint" | "demote" | "suspend" | "restore" | "remove";

const accessViews: ReadonlyArray<{ value: AccessFilter; label: string }> = [
  { value: "active", label: "Active" },
  { value: "admins", label: "Admins" },
  { value: "suspended", label: "Suspended" },
];
const roleLabels = { owner: "Owner", admin: "Admin", member: "Member" };
const actionLabels = { appoint: "Make admin", demote: "Remove admin", suspend: "Suspend access", restore: "Restore access", remove: "Remove for good" };
const confirmLabels = { appoint: "Make admin", demote: "Remove admin", suspend: "Confirm suspension", restore: "Confirm restoration", remove: "Remove for good" };
const setupLabels: Record<AccessRow["setupStatus"], string> = { complete: "Complete", pending: "Not complete", reprompted: "Asked to repeat" };
const notificationLabels: Record<AccessRow["notificationsStatus"], string> = { reachable: "Reachable", "not-reachable": "Not reachable", unknown: "Unknown" };
const activityDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });

let accessRead = 0;

export async function requestMemberAccess(communityId: string, options?: RequestInit): Promise<AccessSnapshot> {
  const sequence = ++accessRead;
  const list = await api(communityPath(communityId) + "/members/access", memberAccessListSchema, { ...options, cache: "no-store" });
  return { ...list, sequence };
}

function confirmations(member: MemberAccessEntry, community: string) {
  const name = member.displayName;
  return {
    appoint: {
      title: `Make ${name} an admin?`,
      description: `${name} can manage members, invitations, reports, and Meetups in ${community}. Your admin permissions apply.`,
      success: `${name} is now an admin.`,
    },
    demote: {
      title: `Remove ${name} as an admin?`,
      description: `${name} stays a member of ${community} and loses admin access on their next request.`,
      success: `${name} is now a member.`,
    },
    suspend: {
      title: `Suspend ${name}’s access to ${community}?`,
      description: member.role === "admin" ? "This also removes the admin role." : undefined,
      success: `${name}’s access suspended.`,
    },
    restore: {
      title: `Restore ${name}’s access to ${community}?`,
      description: `${name} returns as a member.`,
      success: `${name}’s access restored.`,
    },
    remove: {
      title: `Remove ${name} from ${community} for good?`,
      description: `This deletes their membership, profile, photo, and settings in ${community}. Photos they added to Meetup galleries will be removed. Existing reports keep their evidence until it expires. Shared posts will show “Former member.” The other participant in each direct conversation keeps its history. They keep their Folkstead account and other memberships. They’ll need a new invitation to rejoin.`,
      success: `${name} was removed from ${community}.`,
    },
  };
}

function allowedActions(member: MemberAccessEntry, owner: boolean, canRemove: boolean): readonly MemberAction[] {
  if (member.role === "owner" || (member.role === "admin" && !owner)) return [];
  const actions: MemberAction[] = member.status === "suspended" ? ["restore"]
    : owner ? [member.role === "admin" ? "demote" : "appoint", "suspend"] : ["suspend"];
  return canRemove ? [...actions, "remove"] : actions;
}

function danger(action: MemberAction) {
  return action === "suspend" || action === "demote" || action === "remove";
}

export function MemberAccess({ community, initial, setNotice, permissionsControl, permissions }: {
  community: Community;
  initial: AccessSnapshot;
  setNotice: (notice: string) => void;
  permissionsControl?: ReactNode;
  permissions?: ReactNode;
}) {
  const router = useRouter();
  const path = communityPath(community.id) + "/members";
  const [refreshed, setRefreshed] = useState<AccessSnapshot>();
  const [filter, setFilter] = useState<AccessFilter>("active");
  const [expanded, setExpanded] = useState<string>();
  const [confirmation, setConfirmation] = useState<{ action: MemberAction; version: number; reason?: MemberRemovalReason | undefined }>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const section = useRef<HTMLElement>(null);
  const focusConfirmation = useCallback((title: HTMLHeadingElement | null) => title?.focus(), []);
  const current = refreshed && refreshed.sequence > initial.sequence ? refreshed : initial;
  const visible = current.members.filter((member) => filter === "admins" ? member.role === "admin" && member.status === "active" : member.status === filter);
  const owner = community.membership.role === "owner";
  const canRemove = hasAdminPermission(community.membership, "removeMembers");
  const mayRemind = hasAdminPermission(community.membership, "memberReminders");

  async function refresh() {
    heading.current?.focus();
    setPending(true);
    try {
      setRefreshed(await requestMemberAccess(community.id));
      setExpanded(undefined);
      setConfirmation(undefined);
      setError("");
      setStale(false);
    } catch (caught) {
      if (accessDenied(caught)) await router.invalidate();
      setError("We couldn’t refresh member access. Please try again.");
      setStale(true);
    } finally {
      setPending(false);
    }
  }

  /** Shows the setup request just sent. The open row and its focus stay put, and a failed read keeps the list as it is. */
  async function showSetupRequest() {
    try {
      setRefreshed(await requestMemberAccess(community.id));
    } catch (caught) {
      if (accessDenied(caught)) await router.invalidate();
    }
  }

  async function change(member: MemberAccessEntry, action: MemberAction, success: string, reason?: MemberRemovalReason) {
    if (action === "remove" && !reason) return;
    const target = path + "/" + encodeURIComponent(member.membershipId);
    heading.current?.focus();
    setPending(true);
    setError("");
    setNotice("");
    try {
      if (action === "remove") {
        await apiAction(target, { ...jsonPost({ reason, expectedAccessVersion: member.accessVersion }), method: "DELETE" });
      } else {
        const roleChange = action === "appoint" || action === "demote";
        const mutation = roleChange ? { role: action === "appoint" ? "admin" : "member" }
          : { status: action === "suspend" ? "suspended" : "active" };
        await api(target + (roleChange ? "/role" : "/access"), memberAccessEntrySchema, {
          ...jsonPost({ ...mutation, expectedAccessVersion: member.accessVersion }), method: "PATCH",
        });
      }
      setNotice(success);
      await refresh();
    } catch (caught) {
      if (accessDenied(caught)) await router.invalidate();
      setStale(true);
      if (caught instanceof ApiError && caught.code === "MEMBER_ACCESS_STALE") {
        setError("Member access changed while you were reviewing it. Refresh the list before trying again.");
      } else if (caught instanceof ApiError && caught.code === "MEMBER_ACCESS_UNAVAILABLE") {
        setError("Access can’t be restored right now. Refresh the list before trying again.");
      } else {
        setError("We couldn’t update member access. Refresh the list before trying again.");
      }
    } finally {
      setPending(false);
    }
  }

  function cancel(member: MemberAccessEntry) {
    setConfirmation(undefined);
    section.current?.querySelector<HTMLElement>(`[data-member-action="${CSS.escape(member.membershipId)}"]`)?.focus();
  }

  return (
    <section ref={section} className="panel form-stack member-access" aria-labelledby="member-access-heading" aria-busy={pending}>
      <div className="stack-tight">
        <div className="row member-access-header">
          <SectionHeading><h2 id="member-access-heading" ref={heading} tabIndex={-1}>Member Access</h2></SectionHeading>
          {permissionsControl}
        </div>
        <p className="hint">{owner
          ? `You can appoint admins and change access here. Changes apply only to ${community.name}.`
          : "You can suspend and restore members. Only the owner can change an admin’s access."}</p>
        <p>Suspension keeps the member’s profile, posts, and saved sharing choices. Restoring access resumes any sharing choices that are still saved and permitted. Dates other members shared with this person through Selected Members are withdrawn and must be shared again.</p>
        <p className="hint">Reachable members can get notifications from {community.name} on at least one device. Quiet hours and pauses are private and aren’t included.</p>
      </div>
      {permissions}
      <Segmented label="Member access views" value={filter} options={accessViews} disabled={pending} onChange={(value) => {
        setFilter(value); setExpanded(undefined); setConfirmation(undefined);
      }} />
      {visible.length ? <ul className="item-rows member-rows" aria-label={filter === "admins" ? "Admins" : `${filter === "active" ? "Active" : "Suspended"} memberships`}>
        {visible.map((member) => {
          const actions = allowedActions(member, owner, canRemove);
          const showReset = member.status === "active" && member.role !== "owner";
          const canRemind = mayRemind && member.status === "active" && (member.role === "member" || (owner && member.role === "admin"));
          const hasActions = actions.length > 0 || showReset || canRemind;
          const open = expanded === member.membershipId && hasActions;
          const selected = open && confirmation?.version === member.accessVersion ? confirmation.action : undefined;
          const copy = selected && confirmations(member, community.name)[selected];
          const actionsId = "member-actions-" + member.membershipId;
          return <li key={member.membershipId}>
            <div className="member-row">
              <div className="member-row-identity">
                <span className="avatar" aria-hidden="true">{Array.from(member.displayName.trim())[0] ?? "?"}</span>
                <div className="stack-tight">
                  <strong className="item-title">{member.displayName}</strong>
                  <span className="hint">{roleLabels[member.role]}</span>
                </div>
              </div>
              <div className="member-row-actions">
                <Chip tone={member.status === "active" ? "success" : "danger"}>{member.status === "active" ? "Active" : "Suspended"}</Chip>
                {hasActions && <Button type="button" data-member-action={member.membershipId} variant="secondary"
                  aria-expanded={open} aria-controls={open ? actionsId : undefined}
                  aria-label={(open ? "Close actions for " : "Manage ") + member.displayName}
                  disabled={pending || stale}
                  onClick={() => { setExpanded(open ? undefined : member.membershipId); setConfirmation(undefined); setError(""); }}>
                  {open ? "Close" : "Manage"}
                </Button>}
              </div>
            </div>
            <dl className="member-access-facts">
              <div><dt>Last active</dt><dd>{member.lastActiveOn
                ? <time dateTime={member.lastActiveOn}>{activityDate.format(new Date(member.lastActiveOn))}</time>
                : "No activity recorded"}</dd></div>
              <div><dt>Setup</dt><dd>{setupLabels[member.setupStatus]}</dd></div>
              <div><dt>Usual times</dt><dd>{member.usualTimesSet ? "Set" : "Not set"}</dd></div>
              <div><dt>Notifications</dt><dd>{notificationLabels[member.notificationsStatus]}</dd></div>
            </dl>
            {open && <div id={actionsId} className="confirm-inset">
              {selected && copy && actions.includes(selected) ? <>
                <h3 ref={focusConfirmation} tabIndex={-1}>{copy.title}</h3>
                {copy.description && <p className="hint">{copy.description}</p>}
                {selected === "remove" && confirmation && <label className="stack-tight">
                  <span>Reason</span>
                  <Select value={confirmation.reason ?? ""} disabled={pending || stale} onChange={(event) => {
                    const reason = removeMembershipSchema.shape.reason.safeParse(event.target.value);
                    setConfirmation({ ...confirmation, reason: reason.data });
                  }}>
                    <option value="" disabled>Choose a reason</option>
                    {Object.entries(memberRemovalReasonLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </Select>
                </label>}
                <div className="row">
                  <Button type="button" variant={danger(selected) ? "danger" : "primary"} pending={pending}
                    disabled={stale || (selected === "remove" && !confirmation?.reason)}
                    onClick={() => void change(member, selected, copy.success, confirmation?.reason)}>
                    {confirmLabels[selected]}
                  </Button>
                  <Button type="button" variant="quiet" disabled={pending} onClick={() => cancel(member)}>Cancel</Button>
                </div>
              </> : <div className="stack-tight">
                {actions.length > 0 && <div className="row">
                  {actions.map((action) => <Button key={action} type="button" variant={danger(action) ? "danger" : "secondary"}
                    disabled={pending || stale} onClick={() => setConfirmation({ action, version: member.accessVersion })}>
                    {actionLabels[action]}
                  </Button>)}
                </div>}
                {showReset && <PasswordResetLink key={member.accessVersion} pendingAccess={pending || stale}
                  path={path + "/" + encodeURIComponent(member.membershipId) + "/password-reset-link"} setNotice={setNotice} />}
                {canRemind && !stale && <MemberReminderActions path={path + "/" + encodeURIComponent(member.membershipId) + "/reminders"}
                  accessVersion={member.accessVersion} setNotice={setNotice} onSent={(kind) => { if (kind === "setup") void showSetupRequest(); }} />}
              </div>}
            </div>}
          </li>;
        })}
      </ul> : <p className="hint">No {filter === "admins" ? "admins" : filter + " memberships"}.</p>}
      {error && <div className="stack-tight">
        <InlineError>{error}</InlineError>
        <Button type="button" variant="secondary" disabled={pending} onClick={() => void refresh()}>Refresh member access</Button>
      </div>}
    </section>
  );
}

function PasswordResetLink({ path, pendingAccess, setNotice }: { path: string; pendingAccess: boolean; setNotice: (message: string) => void }) {
  const router = useRouter();
  const { pending, status, setStatus, run } = useAction();
  const [url, setUrl] = useState<string>();

  function generate() {
    void run(async (isCurrent) => {
      try {
        const link = await api(path, communityPasswordResetLinkSchema, { method: "POST" });
        if (!isCurrent()) return;
        const canonical = new URL(link.url);
        // A browser shares the site it is using. The native shell needs the public website's URL.
        setUrl(isNative ? canonical.href : new URL(canonical.pathname + canonical.hash, location.origin).href);
        setNotice("Password reset link created.");
      } catch (error) {
        if (accessDenied(error)) await router.invalidate();
        if (error instanceof ApiError && error.code === "COMMUNITY_PASSWORD_RESET_INELIGIBLE") {
          setStatus({ message: "A reset link is unavailable. Ask the member to use their own sign-in or recovery options.", fields: {} });
        } else throw error;
      }
    }, "We couldn’t create a password reset link. Try again.");
  }

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setNotice("Password reset link copied.");
    } catch {
      setStatus({ message: "Copy failed. Select the link and copy it manually.", fields: {} });
    }
  }

  return <div className="stack-tight">
    {url ? <>
      <Field label="Password reset link" hint="This link works once and expires in 24 hours. Share it privately with the member." controlProps={{ readOnly: true, value: url }} />
      <div className="row">
        <Button type="button" variant="secondary" onClick={() => void copy(url)}>Copy reset link</Button>
        <Button type="button" variant="quiet" onClick={() => { setUrl(undefined); setStatus({ message: "", fields: {} }); }}>Dismiss link</Button>
      </div>
    </> : <div><Button type="button" variant="secondary" disabled={pendingAccess} pending={pending} onClick={generate}>Create password reset link</Button></div>}
    {status.message && <InlineError>{status.message}</InlineError>}
  </div>;
}
