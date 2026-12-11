import { useRef, useState } from "react";
import {
  memberAccessEntrySchema,
  memberAccessListSchema,
} from "../../../../../libs/contracts/src/members";
import type { MemberAccessEntry, MemberAccessList } from "../../../../../libs/contracts/src/members";
import type { Community } from "../../../../../libs/contracts/src/community";
import { Button, Chip, Segmented } from "../../../../../libs/ui/src/controls";
import { ApiError, api, communityPath } from "../../api";

type AccessFilter = MemberAccessEntry["status"];
type AccessSnapshot = MemberAccessList & { sequence: number };

const accessViews = [{ value: "active", label: "Active" }, { value: "suspended", label: "Suspended" }] as const;

let accessRead = 0;

export async function requestMemberAccess(communityId: string, options?: RequestInit): Promise<AccessSnapshot> {
  const sequence = ++accessRead;
  const list = await api(communityPath(communityId) + "/members/access", memberAccessListSchema, options);
  return { ...list, sequence };
}

function actionLabel(member: MemberAccessEntry) {
  return member.status === "active" ? `Suspend ${member.displayName}` : `Restore ${member.displayName}`;
}

export function MemberAccess({ community, initial, setNotice }: {
  community: Community;
  initial: AccessSnapshot;
  setNotice: (notice: string) => void;
}) {
  const path = communityPath(community.id) + "/members";
  const [refreshed, setRefreshed] = useState<AccessSnapshot>();
  const [filter, setFilter] = useState<AccessFilter>("active");
  const [confirmation, setConfirmation] = useState<MemberAccessEntry>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const section = useRef<HTMLElement>(null);
  const current = refreshed && refreshed.sequence > initial.sequence ? refreshed : initial;
  const visible = current.members.filter((member) => member.status === filter);

  async function refresh() {
    // Controls are disabled while pending; keep keyboard focus on a stable target.
    heading.current?.focus();
    setPending(true);
    try {
      setRefreshed(await requestMemberAccess(community.id));
      setConfirmation(undefined);
      setError("");
      setStale(false);
    } catch {
      setError("We couldn’t refresh member access. Please try again.");
      setStale(true);
    } finally {
      setPending(false);
    }
  }

  async function changeAccess(member: MemberAccessEntry) {
    const status = member.status === "active" ? "suspended" : "active";
    heading.current?.focus();
    setPending(true);
    setError("");
    setNotice("");
    try {
      await api(path + "/" + encodeURIComponent(member.membershipId) + "/access", memberAccessEntrySchema, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, expectedAccessVersion: member.accessVersion }),
      });
      setConfirmation(undefined);
      setNotice(`${member.displayName}’s access ${status === "active" ? "restored" : "suspended"}.`);
      await refresh();
    } catch (caught) {
      setStale(true);
      if (caught instanceof ApiError && caught.code === "MEMBER_ACCESS_STALE") {
        setError("Member access changed while you were reviewing it. Refresh the list before trying again.");
      } else if (caught instanceof ApiError && caught.code === "MEMBER_ACCESS_UNAVAILABLE") {
        setError("Access can’t be restored right now. Refresh the list before trying again.");
      } else {
        setError("We couldn’t update member access. Please try again.");
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <section ref={section} className="panel form-stack" aria-labelledby="member-access-heading" aria-busy={pending}>
      <div className="stack-tight">
        <h2 id="member-access-heading" ref={heading} tabIndex={-1}>Member Access</h2>
        <p className="hint">Suspension keeps the member’s profile, posts, and saved sharing choices. Restoring access resumes any sharing choices that are still saved and permitted. Dates other members shared with this person through Selected Members are withdrawn and must be shared again.</p>
      </div>
      <Segmented label="Member access views" value={filter} options={accessViews} disabled={pending} onChange={(value) => { setFilter(value); setConfirmation(undefined); }} />
      {visible.length ? <ul className="item-rows member-rows" aria-label={`${filter === "active" ? "Active" : "Suspended"} memberships`}>
        {visible.map((member) => <li key={member.membershipId}>
          <div className="member-row">
            <div className="member-row-identity">
              <span className="avatar" aria-hidden="true">{Array.from(member.displayName.trim())[0] ?? "?"}</span>
              <div className="stack-tight">
                <strong>{member.displayName}</strong>
                <span className="hint">{member.role === "owner" ? "Owner" : "Member"}</span>
              </div>
            </div>
            <div className="member-row-actions">
              <Chip tone={member.status === "active" ? "success" : "danger"}>{member.status === "active" ? "Active" : "Suspended"}</Chip>
              {member.role === "member" && <Button type="button" data-member-action={member.membershipId} variant={member.status === "active" ? "danger" : "secondary"} disabled={pending || stale} onClick={() => { setConfirmation(member); setError(""); }}>
                {actionLabel(member)}
              </Button>}
            </div>
          </div>
          {confirmation?.membershipId === member.membershipId && confirmation.accessVersion === member.accessVersion && <div className="confirm-inset">
            <p>{member.status === "active" ? "Suspend" : "Restore"} {member.displayName}’s access to {community.name}?</p>
            <div className="row">
              <Button type="button" variant={member.status === "active" ? "danger" : "primary"} disabled={pending || stale} onClick={() => void changeAccess(member)}>
                {member.status === "active" ? "Confirm suspension" : "Confirm restoration"}
              </Button>
              <Button type="button" variant="quiet" disabled={pending} onClick={() => { setConfirmation(undefined); section.current?.querySelector<HTMLElement>(`[data-member-action="${CSS.escape(member.membershipId)}"]`)?.focus(); }}>Cancel</Button>
            </div>
          </div>}
        </li>)}
      </ul> : <p className="hint">No {filter} memberships.</p>}
      {error && <div className="stack-tight">
        <p className="error" role="alert">{error}</p>
        <Button type="button" variant="secondary" disabled={pending} onClick={() => void refresh()}>Refresh member access</Button>
      </div>}
    </section>
  );
}
