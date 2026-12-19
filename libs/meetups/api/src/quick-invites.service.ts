import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { and, asc, eq, gt, inArray, isNull, or } from "drizzle-orm";
import type { QuickInviteChat, QuickInvite, QuickInviteInput, QuickInviteInterest, QuickInviteUpdate, QuickInvites } from "#contracts/quick-invite";
import { quickInviteTimeAllowed } from "#contracts/quick-invite";
import type { AreaMember } from "#communities/api";
import type { ChatShareable, ChatShareViewer } from "#messaging/api";
import { CommunityWakeups, DATABASE, featureEnabled, MembershipGuard, MemberVisibility, requireFeature } from "#platform/api";
import type { Database } from "#platform/api";
import { membership } from "#platform/api/schema";
import { MEETUP_CHAT } from "./meetup-chat.js";
import type { MeetupChat } from "./meetup-chat.js";
import { fingerprint, inputError } from "./meetups.service.js";
import { QUICK_INVITE_ALERTS } from "./quick-invite-alerts.js";
import type { QuickInviteAlerts, QuickInviteEvent } from "./quick-invite-alerts.js";
import { quickInvite, quickInviteInterest, quickInviteMutation, meetupAttendanceSharing } from "./schema.js";

type Read = Pick<Database, "select">;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Invite = typeof quickInvite.$inferSelect;
type Viewer = Pick<typeof membership.$inferSelect, "id" | "communityId"> & { community: AreaMember["community"] };
type Change =
  | { action: "edit"; input: QuickInviteUpdate }
  | { action: "cancel"; input: { expectedVersion: number } }
  | { action: "interest"; input: QuickInviteInterest };

function status(row: Invite, now: Date) {
  return row.cancelledAt ? "cancelled" : row.startAt <= now ? "ended" : "active";
}

export function visibleQuickInvites<T extends Pick<Invite, "organizerId">>(
  db: Read, visibility: MemberVisibility, communityId: string, viewerId: string, rows: readonly T[],
) {
  const organizers = visibility.visibleIds(db, {
    communityId, viewerId, subjectIds: [...new Set(rows.map(({ organizerId }) => organizerId))],
  });
  return rows.filter(({ organizerId }) => organizers.has(organizerId));
}

function preview({ id, title, startAt, mode, place, address }: Invite) {
  return { id, title, startAt: startAt.toISOString(), mode, place, address };
}

function fields(input: QuickInviteInput, now: Date) {
  const { title, mode, place, address } = input;
  const startAt = new Date(input.startAt);
  if (!quickInviteTimeAllowed(startAt.getTime(), now.getTime())) {
    throw inputError("startAt", "Choose a start time in the next 24 hours.");
  }
  return { title, startAt, mode, place, address };
}

@Injectable()
export class QuickInvitesService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
    @Inject(MemberVisibility) private readonly visibility: MemberVisibility,
    @Inject(MEETUP_CHAT) private readonly chat: MeetupChat,
    @Inject(QUICK_INVITE_ALERTS) private readonly alert: QuickInviteAlerts,
    @Inject(CommunityWakeups) private readonly wakeups: CommunityWakeups,
  ) {}

  private access(accountId: string, communityId: string): Viewer {
    const access = this.memberships.require(accountId, communityId);
    requireFeature(access.community, "meetups");
    return { ...access.membership, community: access.community };
  }

  private rows(db: Read, viewer: Viewer, now: Date, activeOnly: boolean) {
    const rows = db.select().from(quickInvite).where(and(
      eq(quickInvite.communityId, viewer.communityId),
      activeOnly ? and(isNull(quickInvite.cancelledAt), gt(quickInvite.startAt, now)) : undefined,
    )).orderBy(asc(quickInvite.startAt), asc(quickInvite.id)).all();
    return visibleQuickInvites(db, this.visibility, viewer.communityId, viewer.id, rows);
  }

  private visibleRow(db: Read, viewer: Viewer, id: string) {
    const row = db.select().from(quickInvite).where(and(eq(quickInvite.communityId, viewer.communityId), eq(quickInvite.id, id))).get();
    return row && visibleQuickInvites(db, this.visibility, viewer.communityId, viewer.id, [row])[0];
  }

  private project(db: Read, viewer: Viewer, row: Invite, now: Date, includeRoster = true): QuickInvite {
    const { communityId, organizerId } = row;
    const organizer = db.select({ id: membership.id, displayName: membership.displayName }).from(membership)
      .where(and(eq(membership.communityId, communityId), eq(membership.id, organizerId))).get();
    if (!organizer) throw new Error("Quick invite has no organizer membership");
    const current = status(row, now);
    const isOrganizer = viewer.id === organizerId;
    const interests = current === "active" ? db.select({ id: quickInviteInterest.memberId }).from(quickInviteInterest)
      .where(and(eq(quickInviteInterest.communityId, communityId), eq(quickInviteInterest.inviteId, row.id))).all() : [];
    const visible = this.visibility.visibleIds(db, { communityId, viewerId: organizerId, subjectIds: interests.map(({ id }) => id) });
    const roster = includeRoster && isOrganizer && current === "active"
      ? this.roster(db, viewer, [...visible])
      : null;
    return {
      ...preview(row), ...(current === "active" ? {} : { place: "", address: "" }), status: current, organizer, isOrganizer, roster, version: row.version,
      interested: visible.has(viewer.id), interestCount: visible.size,
    };
  }

  private roster(db: Read, viewer: Viewer, visibleIds: string[]) {
    if (!visibleIds.length || !featureEnabled(viewer.community, "attendee-names")) return [];
    return db.select({ id: membership.id, displayName: membership.displayName }).from(membership)
      .leftJoin(meetupAttendanceSharing, and(eq(meetupAttendanceSharing.communityId, membership.communityId),
        eq(meetupAttendanceSharing.memberId, membership.id)))
      .where(and(eq(membership.communityId, viewer.communityId), inArray(membership.id, visibleIds),
        // A missing setting has the same meaning here as it does on a Meetup.
        or(isNull(meetupAttendanceSharing.shown), eq(meetupAttendanceSharing.shown, true))))
      .orderBy(membership.displayName, membership.id).all();
  }

  home(db: Read, viewer: AreaMember, now = new Date()) {
    return this.rows(db, viewer, now, true).map(preview);
  }

  list(accountId: string, communityId: string): QuickInvites {
    return this.db.transaction((tx) => {
      const viewer = this.access(accountId, communityId);
      const now = new Date();
      const active: QuickInvite[] = [];
      const history: QuickInvites["history"] = [];
      for (const row of this.rows(tx, viewer, now, false)) {
        const current = status(row, now);
        if (current === "active") active.push(this.project(tx, viewer, row, now));
        else history.push({ id: row.id, title: row.title, startAt: row.startAt.toISOString(), status: current });
      }
      return { active, history: history.reverse() };
    });
  }

  detail(accountId: string, communityId: string, id: string) {
    return this.db.transaction((tx) => {
      const viewer = this.access(accountId, communityId);
      return this.project(tx, viewer, this.requireRow(tx, viewer, id), new Date());
    });
  }

  card(db: Read, { accountId, community }: ChatShareViewer, id: string): QuickInviteChat | null {
    if (!featureEnabled(community, "meetups")) return null;
    const actor = db.select({ id: membership.id }).from(membership).where(and(
      eq(membership.communityId, community.id), eq(membership.accountId, accountId),
    )).get();
    if (!actor) return null;
    const viewer = { id: actor.id, communityId: community.id, community };
    const row = this.visibleRow(db, viewer, id);
    if (!row) return null;
    const now = new Date();
    const current = status(row, now);
    if (current === "cancelled") return { status: current };
    const { version, organizer, isOrganizer, interested, interestCount, place, address } = this.project(db, viewer, row, now, false);
    return { ...preview(row), place, address, version, organizer, isOrganizer, interested, interestCount, status: current };
  }

  create(accountId: string, communityId: string, operationKey: string, input: QuickInviteInput) {
    const result = this.db.transaction((tx) => {
      const viewer = this.access(accountId, communityId);
      const now = new Date();
      const hash = fingerprint(input);
      const existing = tx.select().from(quickInvite).where(and(eq(quickInvite.communityId, communityId),
        eq(quickInvite.organizerId, viewer.id), eq(quickInvite.createOperationKey, operationKey))).get();
      if (existing) {
        this.checkReceipt(existing.createFingerprint, hash);
        return { invite: this.project(tx, viewer, existing, now), wake: false, changed: false };
      }
      const row = tx.insert(quickInvite).values({
        ...fields(input, now), id: randomUUID(), communityId, organizerId: viewer.id, createOperationKey: operationKey, createFingerprint: hash,
      }).returning().get();
      const posted = featureEnabled(viewer.community, "chat") && this.chat.quickInvitePosted(tx, communityId, row.id, viewer.id, now);
      const roundupChanged = this.chat.roundupChanged(tx, communityId, now);
      this.alert(tx, { kind: "posted", communityId, inviteId: row.id, actorId: viewer.id, now });
      return { invite: this.project(tx, viewer, row, now), wake: posted || roundupChanged, changed: true };
    }, { behavior: "immediate" });
    if (result.wake) this.chat.wake(communityId);
    if (result.changed) this.wakeups.notify(communityId, "quick-invites", "home");
    return result.invite;
  }

  change(accountId: string, communityId: string, id: string, operationKey: string, change: Change) {
    const result = this.db.transaction((tx) => {
      const viewer = this.access(accountId, communityId);
      const row = this.requireRow(tx, viewer, id);
      const now = new Date();
      const isOrganizer = row.organizerId === viewer.id;
      if (isOrganizer === (change.action === "interest")) {
        throw new ForbiddenException({ code: "QUICK_INVITE_ACTION_DENIED" });
      }
      const receipt = { communityId, inviteId: id, memberId: viewer.id, operationKey };
      const key = and(eq(quickInviteMutation.communityId, communityId), eq(quickInviteMutation.inviteId, id),
        eq(quickInviteMutation.memberId, viewer.id), eq(quickInviteMutation.operationKey, operationKey));
      const hash = fingerprint(change);
      const previous = tx.select({ fingerprint: quickInviteMutation.fingerprint }).from(quickInviteMutation).where(key).get();
      if (previous) {
        this.checkReceipt(previous.fingerprint, hash);
        return { invite: this.project(tx, viewer, row, now), wake: false, changed: false };
      }
      if (status(row, now) !== "active") throw new ConflictException({ code: "QUICK_INVITE_CLOSED" });
      if (row.version !== change.input.expectedVersion) throw new ConflictException({ code: "QUICK_INVITE_CHANGED" });
      const updated = this.applyChange(tx, viewer, row, change, now);
      tx.insert(quickInviteMutation).values({ ...receipt, fingerprint: hash }).run();
      const wake = updated.kind !== undefined && this.chat.quickInviteChanged(tx, communityId, id);
      const roundupChanged = (updated.kind === "updated" || updated.kind === "cancelled") && this.chat.roundupChanged(tx, communityId, now);
      if (updated.kind) this.alert(tx, { kind: updated.kind, communityId, inviteId: id, actorId: viewer.id, now });
      return { invite: this.project(tx, viewer, updated.row, now), wake: wake || roundupChanged, changed: updated.kind !== undefined };
    }, { behavior: "immediate" });
    if (result.wake) this.chat.wake(communityId);
    if (result.changed) this.wakeups.notify(communityId, "quick-invites", "home");
    return result.invite;
  }

  private applyChange(tx: Transaction, viewer: Viewer, row: Invite, change: Change, now: Date): { row: Invite; kind?: QuickInviteEvent["kind"] } {
    if (change.action === "interest") {
      const interest = { communityId: row.communityId, inviteId: row.id, memberId: viewer.id };
      const changed = change.input.interested
        ? tx.insert(quickInviteInterest).values(interest).onConflictDoNothing().run().changes
        : tx.delete(quickInviteInterest).where(and(eq(quickInviteInterest.communityId, interest.communityId),
          eq(quickInviteInterest.inviteId, interest.inviteId), eq(quickInviteInterest.memberId, interest.memberId))).run().changes;
      return changed ? { row, kind: change.input.interested ? "interested" : "withdrawn" } : { row };
    }
    const next = change.action === "edit" ? fields(change.input, now) : { cancelledAt: now };
    if ("startAt" in next && next.startAt.getTime() === row.startAt.getTime() && next.title === row.title
      && next.mode === row.mode && next.place === row.place && next.address === row.address) return { row };
    return {
      row: tx.update(quickInvite).set({ ...next, version: row.version + 1 })
        .where(and(eq(quickInvite.communityId, row.communityId), eq(quickInvite.id, row.id))).returning().get(),
      kind: change.action === "edit" ? "updated" : "cancelled",
    };
  }

  private checkReceipt(previous: string, current: string) {
    if (previous !== current) throw new ConflictException({ code: "OPERATION_KEY_REUSED" });
  }

  private requireRow(db: Read, viewer: Viewer, id: string) {
    const row = this.visibleRow(db, viewer, id);
    if (!row) throw new NotFoundException({ code: "QUICK_INVITE_NOT_FOUND" });
    return row;
  }
}

@Injectable()
export class QuickInviteShareable implements ChatShareable<"quick-invite"> {
  readonly kind = "quick-invite";
  constructor(@Inject(QuickInvitesService) private readonly invites: QuickInvitesService) {}
  requireShareable(): void {
    // These cards are posted by the invite transaction, never by the Chat composer.
    throw new NotFoundException({ code: "QUICK_INVITE_NOT_FOUND" });
  }
  shared(db: Read, viewer: ChatShareViewer, id: string) {
    return this.invites.card(db, viewer, id);
  }
}
