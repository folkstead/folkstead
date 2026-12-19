import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, desc, eq, lt, lte, or, sql } from "drizzle-orm";
import type { CreateReply, CreateThread, Reply, SetOutcome, Thread, ThreadDetail } from "#discussions/contracts";
import { MESSAGE_PHOTOS, photosOff, requirePhotos, resolveMentions } from "#messaging/api";
import type { MessagePhotos } from "#messaging/api";
import { readReplyMentions, readThreadMentions, saveReplyMentions, saveThreadMentions } from "./mentions.js";
import type { Database } from "#platform/api";
import { CommunityWakeups, featureEnabled, MembershipGuard, DATABASE, requireFeature } from "#platform/api";
import { membership } from "#platform/api/schema";
import { reply, thread, threadOutcome } from "./schema.js";

const pageSize = 20;

function cursorMissing() {
  return new BadRequestException({ code: "INVALID_CURSOR" });
}

export function topicMissing() {
  return new NotFoundException({ code: "THREAD_NOT_FOUND" });
}

const replyProjection = { id: reply.id, body: reply.body, createdAt: reply.createdAt, authorDisplayName: membership.displayName, authorId: reply.authorId };
const threadProjection = { id: thread.id, title: thread.title, body: thread.body, createdAt: thread.createdAt, authorDisplayName: membership.displayName, authorId: thread.authorId };

function replyMissing() {
  return new NotFoundException({ code: "REPLY_NOT_FOUND" });
}

function upTo(asOf: number | undefined) {
  return asOf === undefined ? sql`` : sql` and ${reply.createdAt} <= ${asOf}`;
}

// A thread's latest activity: its newest reply (up to asOf, when pinned), otherwise its own creation.
function activityAt(asOf: number | undefined) {
  return sql<number>`coalesce((select max(${reply.createdAt}) from ${reply} where ${reply.communityId} = ${thread.communityId} and ${reply.threadId} = ${thread.id}${upTo(asOf)}), ${thread.createdAt})`;
}

type Reading = Pick<Database, "select">;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type CommunityRow = ReturnType<MembershipGuard["require"]>["community"];
// Photos as this community's switch allows: `on` false hides every photo and refuses new ones.
interface Photos { store: MessagePhotos; on: boolean }
interface ReplyRow { id: string; body: string; createdAt: Date; authorDisplayName: string; authorId: string }
interface ThreadRow extends ReplyRow { title: string }

function displayed<T extends { createdAt: Date }>(row: T) {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

// A reply or topic as this viewer reads it: the saved mentions of members who are still active, with their current
// names, and whether they mention the viewer (never for the viewer's own post).
function replyView(db: Reading, photos: Photos, communityId: string, { authorId, ...row }: ReplyRow, viewerId: string): Reply {
  return displayed({ ...row, ...readReplyMentions(db, communityId, row.id, viewerId, authorId === viewerId), photo: photos.on ? photos.store.size(db, communityId, row.id) : null });
}

function threadView(db: Reading, photos: Photos, communityId: string, { authorId, ...row }: ThreadRow, viewerId: string): Thread {
  return displayed({ ...row, ...readThreadMentions(db, communityId, row.id, viewerId, authorId === viewerId), photo: photos.on ? photos.store.size(db, communityId, row.id) : null });
}

function toPage<T extends { id: string; createdAt: Date }, R>(rows: T[], present: (row: T) => R) {
  const page = rows.slice(0, pageSize);
  return {
    items: page.map(present),
    nextCursor: rows.length > pageSize ? page.at(-1)?.id ?? null : null,
  };
}

@Injectable()
export class ConversationsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
    @Inject(MESSAGE_PHOTOS) private readonly photos: MessagePhotos,
    @Inject(CommunityWakeups) private readonly wakeups: CommunityWakeups,
  ) {}

  // The active member and the community's row, once Discussions is on there.
  private access(accountId: string, communityId: string) {
    const access = this.memberships.require(accountId, communityId);
    requireFeature(access.community, "discussions");
    return access;
  }

  private photosFor(row: CommunityRow): Photos {
    return { store: this.photos, on: featureEnabled(row, "discussion-photos") };
  }

  // A retry must ask for the photo the original claimed, or for none if it had none.
  private differentPhoto(db: Reading, communityId: string, messageId: string, photoId: string | undefined) {
    return this.photos.claimedPhotoId(db, communityId, messageId) !== (photoId ?? null);
  }

  // Any active member may add a photo to a topic or a reply they are posting, while Photos in Discussions is on. With it off, an
  // active member of a community where Discussions is on is told so; everyone else gets a missing community.
  uploadPhoto(accountId: string, communityId: string, operationKey: string, data: unknown) {
    return this.photos.upload(communityId, "discussion", operationKey, data, () => {
      const access = this.access(accountId, communityId);
      requirePhotos(access.community, "discussion-photos");
      return access.membership;
    });
  }

  // The photo of a topic, or of one of its replies.
  readPhoto(accountId: string, communityId: string, threadId: string, replyId?: string) {
    return this.photos.read(communityId, (db) => this.photoTarget(db, accountId, communityId, threadId, replyId));
  }

  // The id a topic's or reply's photo is attached to, once the account is an active member and the topic (and reply) exists
  // in this community. A reply must belong to the topic. Throws the usual not-found otherwise.
  private photoTarget(db: Reading, accountId: string, communityId: string, threadId: string, replyId?: string) {
    requireFeature(this.memberships.require(accountId, communityId).community, "discussion-photos");
    this.findThread(communityId, threadId, db);
    if (replyId === undefined) return threadId;
    const found = db.select({ id: reply.id }).from(reply).where(and(
      eq(reply.communityId, communityId), eq(reply.threadId, threadId), eq(reply.id, replyId),
    )).get();
    if (!found) throw replyMissing();
    return found.id;
  }

  createThread(accountId: string, communityId: string, operationKey: string, { photoId, ...content }: CreateThread): Thread {
    const { view, created } = this.db.transaction((tx) => {
      const { membership, community } = this.access(accountId, communityId);
      const photos = this.photosFor(community);
      const original = tx.select().from(thread).where(and(
        eq(thread.communityId, communityId), eq(thread.authorId, membership.id), eq(thread.createOperationKey, operationKey),
      )).get();
      if (original && (original.title !== content.title || original.body !== content.body || this.differentPhoto(tx, communityId, original.id, photoId))) {
        throw new ConflictException({ code: "CREATE_OPERATION_CONFLICT" });
      }
      let row = original;
      if (!row) {
        const spans = resolveMentions(tx, { communityId, body: content.body, author: membership, place: "discussion" });
        row = tx.insert(thread).values({
          ...content, id: randomUUID(), communityId, authorId: membership.id, createOperationKey: operationKey, createdAt: new Date(),
        }).returning().get();
        saveThreadMentions(tx, communityId, row.id, spans);
        if (photoId) this.claimPhoto(tx, photos, communityId, membership.id, photoId, row.id);
      }
      const view = threadView(tx, photos, communityId, { id: row.id, title: row.title, body: row.body, createdAt: row.createdAt, authorDisplayName: membership.displayName, authorId: row.authorId }, membership.id);
      return { view, created: !original };
    }, { behavior: "immediate" });
    if (created) this.wakeups.notify(communityId, "discussions");
    return view;
  }

  threads(accountId: string, communityId: string, cursor?: { asOf: number; id: string }) {
    const { membership: viewer, community } = this.access(accountId, communityId);
    const photos = this.photosFor(community);
    const scoped = eq(thread.communityId, communityId);
    const asOf = cursor?.asOf;
    const activity = activityAt(asOf);
    const replyCount = sql<number>`(select count(*) from ${reply} where ${reply.communityId} = ${thread.communityId} and ${reply.threadId} = ${thread.id}${upTo(asOf)})`;
    let fromCursor;
    if (cursor) {
      const position = this.db.select({ activity }).from(thread).where(and(scoped, eq(thread.id, cursor.id), lte(thread.createdAt, new Date(cursor.asOf)))).get();
      if (!position) throw cursorMissing();
      fromCursor = or(
        sql`${activity} < ${position.activity}`,
        and(sql`${activity} = ${position.activity}`, lt(thread.id, cursor.id)),
      );
    }
    const rows = this.db.select({ ...threadProjection, replyCount, activity }).from(thread).innerJoin(membership, and(
      eq(thread.communityId, membership.communityId), eq(thread.authorId, membership.id),
    )).where(and(scoped, asOf === undefined ? undefined : lte(thread.createdAt, new Date(asOf)), fromCursor))
      .orderBy(sql`${activity} desc`, desc(thread.id)).limit(pageSize + 1).all();
    const page = rows.slice(0, pageSize);
    const top = page[0];
    let pinned = asOf;
    if (pinned === undefined && top) {
      pinned = top.activity;
      // Every existing row is at or before the pinned time. When it is the current millisecond, wait it out (sub-millisecond)
      // so any later write is stamped after it. Future-dated rows (clock skew) are not waited on and may be paged inexactly.
      if (pinned === Date.now()) while (Date.now() === pinned) { /* spin */ }
    }
    const last = page.at(-1);
    return {
      items: page.map(({ activity: latest, replyCount: replies, ...row }) => ({
        ...threadView(this.db, photos, communityId, row, viewer.id), replyCount: replies, lastActivityAt: new Date(latest).toISOString(),
      })),
      nextCursor: rows.length > pageSize && last && pinned !== undefined ? `${pinned}_${last.id}` : null,
      photosEnabled: photos.on,
    };
  }

  thread(accountId: string, communityId: string, threadId: string): ThreadDetail {
    const { membership, community } = this.access(accountId, communityId);
    return this.detail(this.db, this.photosFor(community), communityId, threadId, membership.id);
  }

  setOutcome(accountId: string, communityId: string, threadId: string, { replyId }: SetOutcome): ThreadDetail {
    const { view, changed } = this.db.transaction((tx) => {
      const { membership, community } = this.access(accountId, communityId);
      const topic = tx.select({ authorId: thread.authorId }).from(thread)
        .where(and(eq(thread.communityId, communityId), eq(thread.id, threadId))).get();
      if (topic?.authorId !== membership.id) throw topicMissing();
      const scoped = and(eq(threadOutcome.communityId, communityId), eq(threadOutcome.threadId, threadId));
      const previous = tx.select({ replyId: threadOutcome.replyId }).from(threadOutcome).where(scoped).get()?.replyId ?? null;
      if (replyId === null) {
        tx.delete(threadOutcome).where(scoped).run();
      } else {
        const found = tx.select({ id: reply.id }).from(reply).where(and(
          eq(reply.communityId, communityId), eq(reply.threadId, threadId), eq(reply.id, replyId),
        )).get();
        if (!found) throw replyMissing();
        tx.insert(threadOutcome).values({ communityId, threadId, replyId }).onConflictDoUpdate({
          target: [threadOutcome.communityId, threadOutcome.threadId], set: { replyId },
        }).run();
      }
      return { view: this.detail(tx, this.photosFor(community), communityId, threadId, membership.id), changed: replyId !== previous };
    }, { behavior: "immediate" });
    if (changed) this.wakeups.notify(communityId, "discussions");
    return view;
  }

  addReply(accountId: string, communityId: string, threadId: string, operationKey: string, { photoId, ...content }: CreateReply): Reply {
    const { view, created } = this.db.transaction((tx) => {
      const { membership, community } = this.access(accountId, communityId);
      const photos = this.photosFor(community);
      this.findThread(communityId, threadId);
      const original = tx.select().from(reply).where(and(
        eq(reply.communityId, communityId), eq(reply.threadId, threadId),
        eq(reply.authorId, membership.id), eq(reply.createOperationKey, operationKey),
      )).get();
      if (original && (original.body !== content.body || this.differentPhoto(tx, communityId, original.id, photoId))) {
        throw new ConflictException({ code: "CREATE_OPERATION_CONFLICT" });
      }
      let row = original;
      if (!row) {
        const spans = resolveMentions(tx, { communityId, body: content.body, author: membership, place: "discussion" });
        row = tx.insert(reply).values({
          ...content, id: randomUUID(), communityId, threadId, authorId: membership.id, createOperationKey: operationKey, createdAt: new Date(),
        }).returning().get();
        saveReplyMentions(tx, communityId, threadId, row.id, spans);
        if (photoId) this.claimPhoto(tx, photos, communityId, membership.id, photoId, row.id);
      }
      const view = replyView(tx, photos, communityId, { id: row.id, body: row.body, createdAt: row.createdAt, authorDisplayName: membership.displayName, authorId: row.authorId }, membership.id);
      return { view, created: !original };
    }, { behavior: "immediate" });
    if (created) this.wakeups.notify(communityId, "discussions");
    return view;
  }

  replies(accountId: string, communityId: string, threadId: string, cursor?: string) {
    const { membership: viewer, community } = this.access(accountId, communityId);
    const photos = this.photosFor(community);
    this.findThread(communityId, threadId);
    const scoped = and(eq(reply.communityId, communityId), eq(reply.threadId, threadId));
    const position = cursor
      ? this.db.select({ createdAt: reply.createdAt }).from(reply).where(and(scoped, eq(reply.id, cursor))).get()
      : undefined;
    if (cursor && !position) throw cursorMissing();
    const fromCursor = cursor && position
      ? or(lt(reply.createdAt, position.createdAt), and(eq(reply.createdAt, position.createdAt), lt(reply.id, cursor)))
      : undefined;
    const rows = this.db.select(replyProjection).from(reply).innerJoin(membership, and(
      eq(reply.communityId, membership.communityId), eq(reply.authorId, membership.id),
    )).where(and(scoped, fromCursor))
      .orderBy(desc(reply.createdAt), desc(reply.id)).limit(pageSize + 1).all();
    return toPage(rows, (row) => replyView(this.db, photos, communityId, row, viewer.id));
  }

  private claimPhoto(tx: Transaction, photos: Photos, communityId: string, memberId: string, photoId: string, messageId: string) {
    if (!photos.on) throw photosOff();
    photos.store.claim(tx, "discussion", communityId, memberId, photoId, messageId);
  }

  private detail(db: Reading, photos: Photos, communityId: string, threadId: string, memberId: string): ThreadDetail {
    const row = this.findThread(communityId, threadId, db);
    const outcome = db.select(replyProjection).from(threadOutcome)
      .innerJoin(reply, and(
        eq(threadOutcome.communityId, reply.communityId), eq(threadOutcome.threadId, reply.threadId), eq(threadOutcome.replyId, reply.id),
      ))
      .innerJoin(membership, and(eq(reply.communityId, membership.communityId), eq(reply.authorId, membership.id)))
      .where(and(eq(threadOutcome.communityId, communityId), eq(threadOutcome.threadId, threadId))).get();
    return {
      ...threadView(db, photos, communityId, row, memberId),
      canSetOutcome: row.authorId === memberId,
      outcome: outcome ? replyView(db, photos, communityId, outcome, memberId) : null,
      photosEnabled: photos.on,
    };
  }

  private findThread(communityId: string, threadId: string, db: Reading = this.db) {
    const row = db.select(threadProjection).from(thread).innerJoin(membership, and(
      eq(thread.communityId, membership.communityId), eq(thread.authorId, membership.id),
    )).where(and(eq(thread.communityId, communityId), eq(thread.id, threadId))).get();
    if (!row) throw topicMissing();
    return row;
  }
}
