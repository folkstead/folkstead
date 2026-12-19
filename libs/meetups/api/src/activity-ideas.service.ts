import { randomUUID } from "node:crypto";
import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, count, desc, eq, exists, gt, inArray, isNull, notInArray, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { ActivityIdea } from "#contracts/activity-idea";
import { activeCommunityMember, CommunityWakeups, DATABASE, MEMBER_BLOCKS, MembershipGuard, requireFeature } from "#platform/api";
import type { Database, MemberBlocks } from "#platform/api";
import { membership, user } from "#platform/api/schema";
import { activityIdea, activityIdeaInterest } from "./schema.js";
import { MEETUP_CHAT } from "./meetup-chat.js";
import type { MeetupChat } from "./meetup-chat.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Member = typeof membership.$inferSelect;
type Idea = typeof activityIdea.$inferSelect;
const lifetime = 30 * 24 * 60 * 60 * 1_000;

function scope(communityId: string, id: string) {
  return and(eq(activityIdea.communityId, communityId), eq(activityIdea.id, id));
}

function missing() {
  return new NotFoundException({ code: "ACTIVITY_IDEA_NOT_FOUND" });
}

function stale() {
  return new ConflictException({ code: "MEETUP_IDEA_STALE", message: "This idea changed. Review the latest details before trying again." });
}

function unavailable() {
  return new ConflictException({ code: "MEETUP_IDEA_UNAVAILABLE", message: "This idea is no longer open." });
}

function state(idea: Idea, now: Date): ActivityIdea["state"] {
  if (idea.meetupId) return "converted";
  if (idea.closedAt) return "closed";
  return idea.expiresAt <= now ? "expired" : "open";
}

function interestCount(tx: Transaction) {
  const activeInterests = tx.select({ total: count() }).from(activityIdeaInterest)
    .innerJoin(membership, and(eq(membership.communityId, activityIdeaInterest.communityId), eq(membership.id, activityIdeaInterest.memberId)))
    .innerJoin(user, eq(user.id, membership.accountId))
    .where(and(eq(activityIdeaInterest.communityId, activityIdea.communityId), eq(activityIdeaInterest.ideaId, activityIdea.id), activeCommunityMember()));
  return sql<number>`${activeInterests}`;
}

@Injectable()
export class ActivityIdeasService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
    @Inject(MEMBER_BLOCKS) private readonly blocks: MemberBlocks,
    @Inject(MEETUP_CHAT) private readonly chat: MeetupChat,
    @Inject(CommunityWakeups) private readonly wakeups: CommunityWakeups,
  ) {}

  private access(accountId: string, communityId: string) {
    const found = this.memberships.require(accountId, communityId);
    requireFeature(found.community, "meetups");
    return found.membership;
  }

  private visibleAuthors(tx: Transaction, actor: Member) {
    const blocked = [...this.blocks.blockedWith(tx, actor.communityId, actor.id)];
    return and(
      eq(activityIdea.communityId, actor.communityId), activeCommunityMember(),
      blocked.length ? notInArray(activityIdea.authorId, blocked) : undefined,
    );
  }

  private rows(tx: Transaction, actor: Member, condition?: SQL) {
    const own = tx.select({ id: activityIdeaInterest.ideaId }).from(activityIdeaInterest).where(and(
      eq(activityIdeaInterest.communityId, activityIdea.communityId), eq(activityIdeaInterest.ideaId, activityIdea.id),
      eq(activityIdeaInterest.memberId, actor.id),
    ));
    return tx.select({
      idea: activityIdea, authorName: membership.displayName, interestCount: interestCount(tx), interested: sql<boolean>`${exists(own)}`.mapWith(Boolean),
    }).from(activityIdea)
      .innerJoin(membership, and(eq(membership.communityId, activityIdea.communityId), eq(membership.id, activityIdea.authorId)))
      .innerJoin(user, eq(user.id, membership.accountId))
      .where(and(this.visibleAuthors(tx, actor), condition))
      .orderBy(desc(activityIdea.createdAt), desc(activityIdea.id)).all();
  }

  private organizers(tx: Transaction, communityId: string, ids: readonly string[]) {
    if (!ids.length) return new Map<string, string>();
    const active = tx.select({ id: membership.id, name: membership.displayName }).from(membership)
      .innerJoin(user, eq(user.id, membership.accountId))
      .where(and(eq(membership.communityId, communityId), inArray(membership.id, [...ids]), activeCommunityMember())).all();
    return new Map(active.map(({ id, name }) => [id, name]));
  }

  private views(tx: Transaction, actor: Member, rows: ReturnType<ActivityIdeasService["rows"]>, now: Date): ActivityIdea[] {
    const organizerIds = [...new Set(rows.flatMap(({ idea }) => idea.organizerId && state(idea, now) === "open" ? [idea.organizerId] : []))];
    const organizers = this.organizers(tx, actor.communityId, organizerIds);
    const blocked = new Map(organizerIds.map((id) => [id, this.blocks.blockedWith(tx, actor.communityId, id)]));
    return rows.map(({ idea, authorName, interestCount: total, interested }) => {
      const status = state(idea, now);
      const open = status === "open";
      const organizerId = idea.organizerId;
      const organizer = organizerId && organizers.has(organizerId) && !blocked.get(organizerId)?.has(idea.authorId)
        ? organizerId : null;
      return {
        id: idea.id, title: idea.title, description: idea.description, authorName,
        organizerName: organizer && !blocked.get(organizer)?.has(actor.id) ? organizers.get(organizer) ?? null : null,
        hasOrganizer: !!organizer, expiresAt: idea.expiresAt.toISOString(), state: status, version: idea.version,
        interested, interestCount: total, canClose: open && actor.id === idea.authorId,
        canOrganize: open && !organizer, canConvert: open && organizer === actor.id, meetupId: idea.meetupId,
      };
    });
  }

  list(accountId: string, communityId: string) {
    return this.db.transaction((tx) => {
      const actor = this.access(accountId, communityId);
      return this.views(tx, actor, this.rows(tx, actor), new Date());
    });
  }

  detail(accountId: string, communityId: string, id: string) {
    return this.db.transaction((tx) => {
      const actor = this.access(accountId, communityId);
      const [view] = this.views(tx, actor, this.rows(tx, actor, scope(communityId, id)), new Date());
      if (!view) throw missing();
      return view;
    });
  }

  priorities(tx: Transaction, actor: Member, now: Date) {
    const total = interestCount(tx);
    return tx.select({ id: activityIdea.id, title: activityIdea.title, interestCount: total }).from(activityIdea)
      .innerJoin(membership, and(eq(membership.communityId, activityIdea.communityId), eq(membership.id, activityIdea.authorId)))
      .innerJoin(user, eq(user.id, membership.accountId))
      .where(and(this.visibleAuthors(tx, actor), isNull(activityIdea.closedAt), gt(activityIdea.expiresAt, now), gt(total, 0)))
      .orderBy(desc(total), desc(activityIdea.createdAt), desc(activityIdea.id)).limit(3).all();
  }

  source(tx: Transaction, actor: Member, meetupId: string) {
    return tx.select({ id: activityIdea.id, title: activityIdea.title }).from(activityIdea)
      .innerJoin(membership, and(eq(membership.communityId, activityIdea.communityId), eq(membership.id, activityIdea.authorId)))
      .innerJoin(user, eq(user.id, membership.accountId))
      .where(and(this.visibleAuthors(tx, actor), eq(activityIdea.meetupId, meetupId))).get();
  }

  create(accountId: string, communityId: string, operationKey: string, fingerprint: string, input: Pick<Idea, "title" | "description">) {
    const { id, changed, created } = this.db.transaction((tx) => {
      const actor = this.access(accountId, communityId);
      const original = tx.select({ id: activityIdea.id, fingerprint: activityIdea.createFingerprint }).from(activityIdea).where(and(
        eq(activityIdea.communityId, communityId), eq(activityIdea.authorId, actor.id), eq(activityIdea.createOperationKey, operationKey),
      )).get();
      if (original) {
        if (original.fingerprint !== fingerprint) throw new ConflictException({ code: "ACTIVITY_IDEA_OPERATION_CONFLICT" });
        return { id: original.id, changed: false, created: false };
      }
      const id = randomUUID();
      const now = new Date();
      tx.insert(activityIdea).values({
        ...input, id, communityId, authorId: actor.id, createdAt: now, expiresAt: new Date(now.getTime() + lifetime),
        createOperationKey: operationKey, createFingerprint: fingerprint,
      }).run();
      return { id, changed: this.chat.roundupChanged(tx, communityId, now), created: true };
    }, { behavior: "immediate" });
    if (changed) this.chat.wake(communityId);
    if (created) this.wakeups.notify(communityId, "activity-ideas", "home");
    return { id };
  }

  private find(tx: Transaction, actor: Member, id: string) {
    const row = this.rows(tx, actor, scope(actor.communityId, id))[0];
    if (!row) throw missing();
    return row.idea;
  }

  private requireOpen(idea: Idea, now: Date) {
    if (state(idea, now) !== "open") throw unavailable();
  }

  interest(accountId: string, communityId: string, id: string, interested: boolean) {
    const changed = this.db.transaction((tx) => {
      const actor = this.access(accountId, communityId);
      this.requireOpen(this.find(tx, actor, id), new Date());
      const saved = interested
        ? tx.insert(activityIdeaInterest).values({ communityId, ideaId: id, memberId: actor.id }).onConflictDoNothing().run()
        : tx.delete(activityIdeaInterest).where(and(
          eq(activityIdeaInterest.communityId, communityId), eq(activityIdeaInterest.ideaId, id), eq(activityIdeaInterest.memberId, actor.id),
        )).run();
      return saved.changes > 0;
    }, { behavior: "immediate" });
    if (changed) this.wakeups.notify(communityId, "activity-ideas", "home");
    return { id };
  }

  private changeOpen(tx: Transaction, idea: Idea, now: Date, expectedVersion: number, changes: Pick<Partial<Idea>, "organizerId" | "closedAt" | "meetupId">) {
    const updated = tx.update(activityIdea).set({ ...changes, version: expectedVersion + 1 }).where(and(
      scope(idea.communityId, idea.id), eq(activityIdea.version, expectedVersion),
      isNull(activityIdea.closedAt), gt(activityIdea.expiresAt, now),
    )).run();
    if (!updated.changes) throw stale();
  }

  volunteer(accountId: string, communityId: string, id: string, volunteering: boolean, expectedVersion: number) {
    const changed = this.db.transaction((tx) => {
      const actor = this.access(accountId, communityId);
      const idea = this.find(tx, actor, id);
      const now = new Date();
      this.requireOpen(idea, now);
      const current = idea.organizerId;
      // A claim can be replayed only while it is still the change at the next version.
      if (volunteering && current === actor.id && idea.version === expectedVersion + 1) return false;
      if (current && current !== actor.id && (!volunteering
        || (this.organizers(tx, communityId, [current]).has(current) && !this.blocks.blockedWith(tx, communityId, current).has(idea.authorId)))) {
        throw new ConflictException({ code: "ACTIVITY_IDEA_ORGANIZER_TAKEN", message: "Another member has offered to organize this idea." });
      }
      if (idea.version !== expectedVersion) throw stale();
      const organizerId = volunteering ? actor.id : null;
      if (organizerId === current) return false;
      this.changeOpen(tx, idea, now, expectedVersion, { organizerId });
      return true;
    }, { behavior: "immediate" });
    // Home does not show who organizes an idea.
    if (changed) this.wakeups.notify(communityId, "activity-ideas");
    return { id };
  }

  close(accountId: string, communityId: string, id: string, expectedVersion: number) {
    const { closed, changed } = this.db.transaction((tx) => {
      const actor = this.access(accountId, communityId);
      const idea = this.find(tx, actor, id);
      if (idea.authorId !== actor.id) throw missing();
      const now = new Date();
      if (state(idea, now) === "closed" && idea.version === expectedVersion + 1) return { closed: false, changed: false };
      this.requireOpen(idea, now);
      this.changeOpen(tx, idea, now, expectedVersion, { closedAt: now });
      return { closed: true, changed: this.chat.roundupChanged(tx, communityId, now) };
    }, { behavior: "immediate" });
    if (changed) this.chat.wake(communityId);
    if (closed) this.wakeups.notify(communityId, "activity-ideas", "home");
    return { id };
  }

  conversion(tx: Transaction, actor: Member, id: string, expectedVersion: number, propose: () => string, now: Date) {
    const idea = this.find(tx, actor, id);
    if (idea.organizerId !== actor.id) throw missing();
    if (idea.meetupId) return idea.meetupId;
    this.requireOpen(idea, now);
    if (idea.version !== expectedVersion) throw stale();
    const meetupId = propose();
    this.changeOpen(tx, idea, now, expectedVersion, { meetupId, closedAt: now });
    return meetupId;
  }
}
