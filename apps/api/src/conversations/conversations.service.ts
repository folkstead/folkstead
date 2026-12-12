import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, desc, eq, lt, or } from "drizzle-orm";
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

  threads(accountId: string, communityId: string, cursor?: string) {
    this.memberships.require(accountId, communityId);
    const scoped = eq(thread.communityId, communityId);
    const position = cursor
      ? this.db.select({ createdAt: thread.createdAt }).from(thread).where(and(scoped, eq(thread.id, cursor))).get()
      : undefined;
    if (cursor && !position) throw cursorMissing();
    const fromCursor = cursor && position
      ? or(lt(thread.createdAt, position.createdAt), and(eq(thread.createdAt, position.createdAt), lt(thread.id, cursor)))
      : undefined;
    const rows = this.db.select(threadProjection).from(thread).innerJoin(membership, and(
      eq(thread.communityId, membership.communityId), eq(thread.authorId, membership.id),
    )).where(and(scoped, fromCursor))
      .orderBy(desc(thread.createdAt), desc(thread.id)).limit(pageSize + 1).all();
    return toPage(rows);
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
