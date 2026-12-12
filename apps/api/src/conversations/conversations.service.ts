import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, desc, eq, lt, lte, or, sql } from "drizzle-orm";
import type { CreateReply, CreateThread, Reply, SetOutcome, SharedThread, Thread, ThreadDetail } from "../../../../libs/contracts/src/conversation.js";
import { MembershipGuard } from "../communities/membership.guard.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { membership, reply, thread, threadOutcome } from "../db/schema.js";

const pageSize = 20;

function cursorMissing() {
  return new BadRequestException({ code: "INVALID_CURSOR" });
}

function topicMissing() {
  return new NotFoundException({ code: "THREAD_NOT_FOUND" });
}

const replyProjection = { id: reply.id, body: reply.body, createdAt: reply.createdAt, authorDisplayName: membership.displayName };
const threadProjection = { id: thread.id, title: thread.title, body: thread.body, createdAt: thread.createdAt, authorDisplayName: membership.displayName };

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

function displayed<T extends { createdAt: Date }>(row: T) {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

function toPage<T extends { id: string; createdAt: Date }>(rows: T[]) {
  const page = rows.slice(0, pageSize);
  return {
    items: page.map(displayed),
    nextCursor: rows.length > pageSize ? page.at(-1)?.id ?? null : null,
  };
}

@Injectable()
export class ConversationsService {
  constructor(
    @Inject(DATABASE) private readonly db: AppDatabase,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
  ) {}

  createThread(accountId: string, communityId: string, operationKey: string, content: CreateThread): Thread {
    return this.db.transaction((tx) => {
      const { membership } = this.memberships.require(accountId, communityId);
      const original = tx.select().from(thread).where(and(
        eq(thread.communityId, communityId), eq(thread.authorId, membership.id), eq(thread.createOperationKey, operationKey),
      )).get();
      if (original && (original.title !== content.title || original.body !== content.body)) {
        throw new ConflictException({ code: "CREATE_OPERATION_CONFLICT" });
      }
      const row = original ?? tx.insert(thread).values({
        ...content, id: randomUUID(), communityId, authorId: membership.id, createOperationKey: operationKey, createdAt: new Date(),
      }).returning().get();
      return displayed({ id: row.id, title: row.title, body: row.body, createdAt: row.createdAt, authorDisplayName: membership.displayName });
    }, { behavior: "immediate" });
  }

  threads(accountId: string, communityId: string, cursor?: { asOf: number; id: string }) {
    this.memberships.require(accountId, communityId);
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
      items: page.map(({ activity: latest, ...row }) => ({ ...displayed(row), lastActivityAt: new Date(latest).toISOString() })),
      nextCursor: rows.length > pageSize && last && pinned !== undefined ? `${pinned}_${last.id}` : null,
    };
  }

  thread(accountId: string, communityId: string, threadId: string): ThreadDetail {
    const { membership } = this.memberships.require(accountId, communityId);
    return this.detail(this.db, communityId, threadId, membership.id);
  }

  setOutcome(accountId: string, communityId: string, threadId: string, { replyId }: SetOutcome): ThreadDetail {
    return this.db.transaction((tx) => {
      const { membership } = this.memberships.require(accountId, communityId);
      const topic = tx.select({ authorId: thread.authorId }).from(thread)
        .where(and(eq(thread.communityId, communityId), eq(thread.id, threadId))).get();
      if (topic?.authorId !== membership.id) throw topicMissing();
      const scoped = and(eq(threadOutcome.communityId, communityId), eq(threadOutcome.threadId, threadId));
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
      return this.detail(tx, communityId, threadId, membership.id);
    }, { behavior: "immediate" });
  }

  addReply(accountId: string, communityId: string, threadId: string, operationKey: string, content: CreateReply): Reply {
    return this.db.transaction((tx) => {
      const { membership } = this.memberships.require(accountId, communityId);
      this.findThread(communityId, threadId);
      const original = tx.select().from(reply).where(and(
        eq(reply.communityId, communityId), eq(reply.threadId, threadId),
        eq(reply.authorId, membership.id), eq(reply.createOperationKey, operationKey),
      )).get();
      if (original && original.body !== content.body) {
        throw new ConflictException({ code: "CREATE_OPERATION_CONFLICT" });
      }
      const row = original ?? tx.insert(reply).values({
        ...content, id: randomUUID(), communityId, threadId, authorId: membership.id, createOperationKey: operationKey, createdAt: new Date(),
      }).returning().get();
      return displayed({ id: row.id, body: row.body, createdAt: row.createdAt, authorDisplayName: membership.displayName });
    }, { behavior: "immediate" });
  }

  replies(accountId: string, communityId: string, threadId: string, cursor?: string) {
    this.memberships.require(accountId, communityId);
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
    return toPage(rows);
  }

  shareable(db: Pick<AppDatabase, "select">, communityId: string, threadId: string) {
    const row = this.sharedRow(db, communityId, threadId);
    if (!row) throw topicMissing();
    return row;
  }

  shared(db: Pick<AppDatabase, "select">, communityId: string, threadId: string): SharedThread {
    const row = this.sharedRow(db, communityId, threadId);
    return row ? { available: true, id: row.id, title: row.title } : { available: false };
  }

  private sharedRow(db: Pick<AppDatabase, "select">, communityId: string, threadId: string) {
    return db.select({ id: thread.id, title: thread.title }).from(thread)
      .where(and(eq(thread.communityId, communityId), eq(thread.id, threadId))).get();
  }

  private detail(db: Pick<AppDatabase, "select">, communityId: string, threadId: string, memberId: string): ThreadDetail {
    const row = this.findThread(communityId, threadId, db);
    const outcome = db.select(replyProjection).from(threadOutcome)
      .innerJoin(reply, and(
        eq(threadOutcome.communityId, reply.communityId), eq(threadOutcome.threadId, reply.threadId), eq(threadOutcome.replyId, reply.id),
      ))
      .innerJoin(membership, and(eq(reply.communityId, membership.communityId), eq(reply.authorId, membership.id)))
      .where(and(eq(threadOutcome.communityId, communityId), eq(threadOutcome.threadId, threadId))).get();
    const { authorId, ...topic } = row;
    return { ...displayed(topic), canSetOutcome: authorId === memberId, outcome: outcome ? displayed(outcome) : null };
  }

  private findThread(communityId: string, threadId: string, db: Pick<AppDatabase, "select"> = this.db) {
    const row = db.select({ ...threadProjection, authorId: thread.authorId }).from(thread).innerJoin(membership, and(
      eq(thread.communityId, membership.communityId), eq(thread.authorId, membership.id),
    )).where(and(eq(thread.communityId, communityId), eq(thread.id, threadId))).get();
    if (!row) throw topicMissing();
    return row;
  }
}
