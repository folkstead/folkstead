import { useState } from "react";
import {
  memberAccessEntrySchema,
  memberAccessListSchema,
} from "../../../../../libs/contracts/src/members";
import type { MemberAccessEntry, MemberAccessList } from "../../../../../libs/contracts/src/members";
import type { Community } from "../../../../../libs/contracts/src/community";
import { Button } from "../../../../../libs/ui/src/controls";
import { ApiError, api, communityPath } from "../../api";

type AccessFilter = MemberAccessEntry["status"];
type AccessSnapshot = MemberAccessList & { sequence: number };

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
  const current = refreshed && refreshed.sequence > initial.sequence ? refreshed : initial;
  const visible = current.members.filter((member) => member.status === filter);

  async function refresh() {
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
    <section className="panel form-stack" aria-labelledby="member-access-heading" aria-busy={pending}>
      <div className="stack-tight">
        <h2 id="member-access-heading">Member Access</h2>
        <p className="hint">Suspension keeps the member’s profile, posts, and saved sharing choices. Restoring access resumes any sharing choices that are still saved and permitted.</p>
      </div>
      <div className="row" aria-label="Member access views">
        <Button type="button" variant={filter === "active" ? "primary" : "secondary"} aria-pressed={filter === "active"} disabled={pending} onClick={() => { setFilter("active"); setConfirmation(undefined); }}>Active</Button>
        <Button type="button" variant={filter === "suspended" ? "primary" : "secondary"} aria-pressed={filter === "suspended"} disabled={pending} onClick={() => { setFilter("suspended"); setConfirmation(undefined); }}>Suspended</Button>
      </div>
      {visible.length ? <ul className="invitation-list" aria-label={`${filter === "active" ? "Active" : "Suspended"} memberships`}>
        {visible.map((member) => <li className="invitation-row" key={member.membershipId}>
          <div className="row spread">
            <div className="stack-tight">
              <strong>{member.displayName}</strong>
              <span className="hint">{member.role === "owner" ? "Owner" : "Member"}</span>
            </div>
            <span className="chip">{member.status === "active" ? "Active" : "Suspended"}</span>
          </div>
          {member.role === "member" && <Button type="button" variant="secondary" disabled={pending || stale} onClick={() => { setConfirmation(member); setError(""); }}>
            {actionLabel(member)}
          </Button>}
          {confirmation?.membershipId === member.membershipId && confirmation.accessVersion === member.accessVersion && <div className="stack-tight">
            <p>{member.status === "active" ? "Suspend" : "Restore"} {member.displayName}’s access to {community.name}?</p>
            <div className="row">
              <Button type="button" disabled={pending || stale} onClick={() => void changeAccess(member)}>
                {member.status === "active" ? "Confirm suspension" : "Confirm restoration"}
              </Button>
              <Button type="button" variant="secondary" disabled={pending} onClick={() => setConfirmation(undefined)}>Cancel</Button>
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
