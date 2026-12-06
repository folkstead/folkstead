import { randomUUID } from "node:crypto";
import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, desc, eq, lt, or } from "drizzle-orm";
import type { CreateReply, CreateThread, Reply, Thread } from "../../../../libs/contracts/src/conversation.js";
import { MembershipGuard } from "../communities/membership.guard.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { membership, reply, thread } from "../db/schema.js";

const pageSize = 20;

function cursorMissing() {
  return new BadRequestException({ code: "INVALID_CURSOR" });
}

function topicMissing() {
  return new NotFoundException({ code: "THREAD_NOT_FOUND" });
}

const replyProjection = { id: reply.id, body: reply.body, createdAt: reply.createdAt, authorDisplayName: membership.displayName };
const threadProjection = { id: thread.id, title: thread.title, body: thread.body, createdAt: thread.createdAt, authorDisplayName: membership.displayName };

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

  createThread(accountId: string, communityId: string, content: CreateThread): Thread {
    const { membership } = this.memberships.require(accountId, communityId);
    const id = randomUUID();
    const createdAt = new Date();
    this.db.insert(thread).values({ ...content, id, communityId, authorId: membership.id, createdAt }).run();
    return displayed({ ...content, id, createdAt, authorDisplayName: membership.displayName });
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

  thread(accountId: string, communityId: string, threadId: string): Thread {
    this.memberships.require(accountId, communityId);
    return displayed(this.findThread(communityId, threadId));
  }

  addReply(accountId: string, communityId: string, threadId: string, content: CreateReply): Reply {
    const { membership } = this.memberships.require(accountId, communityId);
    this.findThread(communityId, threadId);
    const id = randomUUID();
    const createdAt = new Date();
    this.db.insert(reply).values({ ...content, id, communityId, threadId, authorId: membership.id, createdAt }).run();
    return displayed({ ...content, id, createdAt, authorDisplayName: membership.displayName });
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

  private findThread(communityId: string, threadId: string) {
    const row = this.db.select(threadProjection).from(thread).innerJoin(membership, and(
      eq(thread.communityId, membership.communityId), eq(thread.authorId, membership.id),
    )).where(and(eq(thread.communityId, communityId), eq(thread.id, threadId))).get();
    if (!row) throw topicMissing();
    return row;
  }
}
