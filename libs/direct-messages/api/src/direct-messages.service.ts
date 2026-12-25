import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { BadRequestException, ConflictException, HttpException, HttpStatus, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, count, desc, eq, gt, isNull, lt, lte, ne, notExists, or, sql } from "drizzle-orm";
import { chatPhotoQuote, chatQuoteExcerptLength } from "#contracts/chat";
import type { ChatChangesQuery, ChatMessagesQuery, ChatReadPosition, EditChatMessage, SetChatReaction } from "#contracts/chat";
import type { SetChatPoll } from "#contracts/chat-poll";
import { canAdminister } from "#contracts/community";
import { messageExcerpt, messageFirstLine } from "#contracts/message-markdown";
import { directConversationDailyLimit, directLastLineLength } from "#direct-messages/contracts";
import type {
  CreateDirectMessage, DirectChanges, DirectConversation, DirectConversationList, DirectConversationsQuery, DirectLastMessage, DirectMessage, DirectMessagePage,
  DirectSendBlockedReason, DirectUnreadSummary, OpenDirectConversation, RemoveDirectMessage,
} from "#direct-messages/contracts";
import { ChatArrivals, encodePageCursor, fingerprint, MESSAGE_PHOTOS, pageCursor, REACTION_PUSH, requirePhotos } from "#messaging/api";
import type { MessagePhotos, ReactionPush } from "#messaging/api";
import { newChatPoll, pollShowsTotals, projectChatPoll, updateChatPoll } from "#messaging/api";
import type { Database, FeatureRow } from "#platform/api";
import { activeCommunityMember, missingCommunity, DATABASE, featureEnabled, MemberLifecycle, photoVersion, requireFeature } from "#platform/api";
import { community, memberPhoto, membership, user } from "#platform/api/schema";
import { DIRECT_MESSAGE_PUSH } from "./direct-message-push.js";
import type { DirectMessagePush } from "./direct-message-push.js";
import { directBlock, directConversation, directMessage, directMessageChange, directMessageReaction, directMutation, directMute, directPollVote, directReadPosition } from "./schema.js";

type ReadDatabase = Pick<Database, "select">;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
// The active member with the community's feature columns, which the membership check loads in the same query, so the
// photo switch costs no query.
type Member = typeof membership.$inferSelect & { community: FeatureRow };
type ConversationRow = typeof directConversation.$inferSelect;
type MessageRow = typeof directMessage.$inferSelect;

const mutationChanges = { edit: "edited", remove: "removed", reaction: "reaction-updated", poll: "poll-updated" } as const;

function pollVotes(row: MessageRow) {
  return and(eq(directPollVote.communityId, row.communityId), eq(directPollVote.conversationId, row.conversationId), eq(directPollVote.messageId, row.id));
}

// An active member acting in one of their own conversations, with the conversation as read in the same transaction.
export interface Participant { member: Member; conversation: ConversationRow; otherId: string }

const day = 86_400_000;

// Everyone who is not a participant, including owners, staff, and other communities' members, gets this answer,
// which is also the answer for a conversation that does not exist.
function missingConversation() {
  return new NotFoundException({ code: "DIRECT_CONVERSATION_NOT_FOUND" });
}

export function missingDirectMessage() {
  return new NotFoundException({ code: "DIRECT_MESSAGE_NOT_FOUND" });
}

// Direct Messages nests under Chat (decision 5): while it or Chat is off, every endpoint answers as for a missing community.
function activeMember(db: ReadDatabase, accountId: string, communityId: string): Member | undefined {
  const row = db.select({
    membership, features: { featureSwitches: community.featureSwitches, plan: community.plan, featureAvailability: community.featureAvailability },
  }).from(membership).innerJoin(user, eq(user.id, membership.accountId)).innerJoin(community, eq(community.id, membership.communityId)).where(and(
    eq(membership.communityId, communityId), eq(membership.accountId, accountId), activeCommunityMember(),
  )).get();
  if (!row) return undefined;
  requireFeature(row.features, "direct-messages");
  return { ...row.membership, community: row.features };
}

// Photos in Direct Messages: while off, photos already sent are hidden and none can be sent.
function photosShown(member: Member) {
  return featureEnabled(member.community, "direct-message-photos");
}

function requireMember(db: ReadDatabase, accountId: string, communityId: string) {
  const member = activeMember(db, accountId, communityId);
  if (!member) throw missingCommunity();
  return member;
}

// The one access rule: an active member of this community who is one of the conversation's two participants. Exported for
// Chat's reports, which read one reported message as its reporter does.
export function directParticipant(db: ReadDatabase, accountId: string, communityId: string, conversationId: string): Participant {
  const member = activeMember(db, accountId, communityId);
  const conversation = member && db.select().from(directConversation).where(and(
    eq(directConversation.communityId, communityId), eq(directConversation.id, conversationId), includesMember(member.id),
  )).get();
  if (!member || !conversation) throw missingConversation();
  return { member, conversation, otherId: conversation.lowMemberId === member.id ? conversation.highMemberId : conversation.lowMemberId };
}

// Whether the participant may see the photos of this conversation now.
export function directPhotosShown({ member }: Participant) {
  return photosShown(member);
}

// One message of the participant's conversation, removed or not.
export function directMessageFor(db: ReadDatabase, { conversation }: Participant, messageId: string) {
  return db.select().from(directMessage).where(and(inConversation(conversation), eq(directMessage.id, messageId))).get();
}

// The other participant's community display name and photo while their membership and account are active.
function activeProfile(db: ReadDatabase, communityId: string, memberId: string) {
  const profile = db.select({ displayName: membership.displayName, storageKey: memberPhoto.storageKey }).from(membership)
    .innerJoin(user, eq(user.id, membership.accountId))
    .leftJoin(memberPhoto, and(eq(memberPhoto.membershipId, membership.id), eq(memberPhoto.communityId, membership.communityId)))
    .where(and(eq(membership.communityId, communityId), eq(membership.id, memberId), activeCommunityMember())).get();
  return profile
    ? { displayName: profile.displayName, photoVersion: profile.storageKey === null ? null : photoVersion(profile.storageKey) }
    : null;
}

function includesMember(memberId: string) {
  return or(eq(directConversation.lowMemberId, memberId), eq(directConversation.highMemberId, memberId));
}

function inConversation(conversation: ConversationRow) {
  return and(eq(directMessage.communityId, conversation.communityId), eq(directMessage.conversationId, conversation.id));
}

function unreadMessages(conversation: ConversationRow, memberId: string, readSequence: number) {
  return and(inConversation(conversation), gt(directMessage.sequence, readSequence), ne(directMessage.authorId, memberId), isNull(directMessage.removedAt));
}

function readSequence(db: ReadDatabase, conversation: ConversationRow, memberId: string) {
  return db.select({ sequence: directReadPosition.sequence }).from(directReadPosition).where(and(
    eq(directReadPosition.communityId, conversation.communityId), eq(directReadPosition.conversationId, conversation.id),
    eq(directReadPosition.memberId, memberId),
  )).get()?.sequence ?? 0;
}

function sendBlocked() {
  return new ConflictException({ code: "DIRECT_CONVERSATION_UNAVAILABLE" });
}

function recordChange(tx: Transaction, conversation: ConversationRow, kind: typeof directMessageChange.$inferInsert["kind"], message: MessageRow) {
  const head = tx.update(directConversation).set({ changeHead: sql`${directConversation.changeHead} + 1` })
    .where(and(eq(directConversation.communityId, conversation.communityId), eq(directConversation.id, conversation.id)))
    .returning({ cursor: directConversation.changeHead }).get();
  if (!head) throw new Error("Missing direct conversation");
  tx.insert(directMessageChange).values({
    communityId: conversation.communityId, conversationId: conversation.id, cursor: head.cursor, kind, messageId: message.id, messageVersion: message.version,
  }).run();
}

// In-process wakeups for each member's direct-message stream, published after commit to the participants only.
@Injectable()
export class DirectMessageWakeups {
  private readonly events = new EventEmitter().setMaxListeners(0);

  subscribe(communityId: string, memberId: string, listener: (conversationId: string) => void) {
    const key = `${communityId}:${memberId}`;
    this.events.on(key, listener);
    return () => this.events.off(key, listener);
  }

  notify(communityId: string, memberIds: readonly string[], conversationId: string) {
    for (const memberId of memberIds) this.events.emit(`${communityId}:${memberId}`, conversationId);
  }
}

@Injectable()
export class DirectMessagesService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(DirectMessageWakeups) private readonly wakeups: DirectMessageWakeups,
    @Inject(ChatArrivals) private readonly arrivals: ChatArrivals,
    @Inject(MESSAGE_PHOTOS) private readonly photos: MessagePhotos,
    @Inject(DIRECT_MESSAGE_PUSH) private readonly push: DirectMessagePush,
    @Inject(REACTION_PUSH) private readonly reactionPush: ReactionPush,
    @Inject(MemberLifecycle) private readonly lifecycle: MemberLifecycle,
  ) {}

  subscribe(communityId: string, memberId: string, listener: (conversationId: string) => void) {
    return this.wakeups.subscribe(communityId, memberId, listener);
  }

  access(accountId: string, communityId: string) {
    return requireMember(this.db, accountId, communityId);
  }

  // Moves whenever any of the member's conversations records a change, for the stream heartbeat.
  head(accountId: string, communityId: string) {
    const member = requireMember(this.db, accountId, communityId);
    return this.db.select({ head: sql<number>`coalesce(sum(${directConversation.changeHead}), 0)`.mapWith(Number) }).from(directConversation)
      .where(and(eq(directConversation.communityId, communityId), includesMember(member.id))).get()?.head ?? 0;
  }

  private participant(db: ReadDatabase, accountId: string, communityId: string, conversationId: string): Participant {
    return directParticipant(db, accountId, communityId, conversationId);
  }

  private message(db: ReadDatabase, participant: Participant, messageId: string) {
    return directMessageFor(db, participant, messageId);
  }

  // A participant who can send a photo in the conversation now stores one for a message. With photos off, the participant is told so.
  uploadPhoto(accountId: string, communityId: string, conversationId: string, operationKey: string, data: unknown) {
    return this.photos.upload(communityId, "direct", operationKey, data, (db) => {
      const participant = this.participant(db, accountId, communityId, conversationId);
      requirePhotos(participant.member.community, "direct-message-photos");
      this.requireSending(db, participant);
      return participant.member;
    });
  }

  // A message's photo, for a participant while photos are shown and the message stands.
  readPhoto(accountId: string, communityId: string, conversationId: string, messageId: string) {
    return this.photos.read(communityId, (db) => {
      const participant = this.participant(db, accountId, communityId, conversationId);
      if (!directPhotosShown(participant)) return undefined;
      const message = this.message(db, participant, messageId);
      return message && !message.removedAt ? message.id : undefined;
    });
  }

  open(accountId: string, communityId: string, operationKey: string, input: OpenDirectConversation): DirectConversation {
    const requestFingerprint = fingerprint(input);
    return this.db.transaction((tx) => {
      const member = requireMember(tx, accountId, communityId);
      const original = tx.select().from(directConversation).where(and(
        eq(directConversation.communityId, communityId), eq(directConversation.createdById, member.id), eq(directConversation.createOperationKey, operationKey),
      )).get();
      if (original) {
        if (original.createFingerprint !== requestFingerprint) throw new ConflictException({ code: "CREATE_OPERATION_CONFLICT" });
        return this.projectConversation(tx, member, original);
      }
      if (input.memberId === member.id) throw new BadRequestException({ code: "DIRECT_CONVERSATION_SELF" });
      if (activeProfile(tx, communityId, input.memberId) === null) throw new NotFoundException({ code: "MEMBER_NOT_FOUND" });
      const [lowMemberId, highMemberId] = member.id < input.memberId ? [member.id, input.memberId] : [input.memberId, member.id];
      // Opening an existing conversation always works, even while sending is unavailable, so it reveals no block.
      const existing = tx.select().from(directConversation).where(and(
        eq(directConversation.communityId, communityId), eq(directConversation.lowMemberId, lowMemberId), eq(directConversation.highMemberId, highMemberId),
      )).get();
      if (existing) return this.projectConversation(tx, member, existing);
      const now = new Date();
      const started = tx.select({ value: count() }).from(directConversation).where(and(
        eq(directConversation.communityId, communityId), eq(directConversation.createdById, member.id),
        gt(directConversation.createdAt, new Date(now.getTime() - day)),
      )).get()?.value ?? 0;
      if (started >= directConversationDailyLimit) throw new HttpException({ code: "DIRECT_CONVERSATION_RATE_LIMITED" }, HttpStatus.TOO_MANY_REQUESTS);
      const created = tx.insert(directConversation).values({
        id: randomUUID(), communityId, lowMemberId, highMemberId, createdById: member.id, createOperationKey: operationKey,
        createFingerprint: requestFingerprint, createdAt: now, lastActivityAt: now,
      }).returning().get();
      return this.projectConversation(tx, member, created);
    }, { behavior: "immediate" });
  }

  // Conversations with at least one message, and empty ones this member opened, most recently active first.
  list(accountId: string, communityId: string, query: DirectConversationsQuery): DirectConversationList {
    return this.db.transaction((tx) => {
      const member = requireMember(tx, accountId, communityId);
      const cursor = pageCursor(query.cursor, communityId, "direct-conversations", member.id);
      const rows = tx.select().from(directConversation).where(and(
        eq(directConversation.communityId, communityId), includesMember(member.id),
        or(gt(directConversation.messageHead, 0), eq(directConversation.createdById, member.id)),
        cursor ? or(lt(directConversation.lastActivityAt, new Date(cursor.at)),
          and(eq(directConversation.lastActivityAt, new Date(cursor.at)), lt(directConversation.id, cursor.id))) : undefined,
      )).orderBy(desc(directConversation.lastActivityAt), desc(directConversation.id)).limit(query.limit + 1).all();
      const items = rows.slice(0, query.limit);
      const last = items.at(-1);
      return {
        items: items.map((row) => this.projectConversation(tx, member, row)),
        nextCursor: rows.length > query.limit && last
          ? encodePageCursor({ communityId, scope: "direct-conversations", key: member.id, at: last.lastActivityAt.getTime(), id: last.id })
          : null,
      };
    });
  }

  summary(accountId: string, communityId: string): DirectUnreadSummary {
    return this.db.transaction((tx) => {
      const member = requireMember(tx, accountId, communityId);
      const muted = tx.select({ one: sql`1` }).from(directMute).where(and(
        eq(directMute.communityId, directMessage.communityId), eq(directMute.conversationId, directMessage.conversationId), eq(directMute.memberId, member.id),
      ));
      const unread = tx.select({ value: count() }).from(directMessage)
        .innerJoin(directConversation, and(eq(directConversation.communityId, directMessage.communityId), eq(directConversation.id, directMessage.conversationId)))
        .leftJoin(directReadPosition, and(
          eq(directReadPosition.communityId, directMessage.communityId), eq(directReadPosition.conversationId, directMessage.conversationId),
          eq(directReadPosition.memberId, member.id),
        ))
        .where(and(
          eq(directMessage.communityId, communityId), includesMember(member.id), ne(directMessage.authorId, member.id), isNull(directMessage.removedAt),
          gt(directMessage.sequence, sql`coalesce(${directReadPosition.sequence}, 0)`), notExists(muted),
        )).get()?.value ?? 0;
      return { unread };
    });
  }

  conversation(accountId: string, communityId: string, conversationId: string): DirectConversation {
    return this.db.transaction((tx) => {
      const { member, conversation } = this.participant(tx, accountId, communityId, conversationId);
      return this.projectConversation(tx, member, conversation);
    });
  }

  messages(accountId: string, communityId: string, conversationId: string, query: ChatMessagesQuery): DirectMessagePage {
    return this.db.transaction((tx) => {
      const participant = this.participant(tx, accountId, communityId, conversationId);
      const { member, conversation } = participant;
      const readPosition = readSequence(tx, conversation, member.id);
      const unreadWhere = unreadMessages(conversation, member.id, readPosition);
      const firstUnreadSequence = tx.select({ sequence: directMessage.sequence }).from(directMessage)
        .where(unreadWhere).orderBy(asc(directMessage.sequence)).limit(1).get()?.sequence ?? null;
      const unreadCount = tx.select({ value: count() }).from(directMessage).where(unreadWhere).get()?.value ?? 0;
      const within = inConversation(conversation);
      let rows: MessageRow[];
      if (query.around || (!query.newest && query.beforeSequence === undefined && query.afterSequence === undefined && firstUnreadSequence !== null)) {
        const around = query.around
          ? tx.select({ sequence: directMessage.sequence }).from(directMessage).where(and(within, eq(directMessage.id, query.around))).get()?.sequence
          : firstUnreadSequence ?? undefined;
        if (around === undefined) throw missingDirectMessage();
        const before = Math.floor((query.limit - 1) / 2);
        const older = tx.select().from(directMessage).where(and(within, lte(directMessage.sequence, around)))
          .orderBy(desc(directMessage.sequence)).limit(before + 1).all().reverse();
        const newer = tx.select().from(directMessage).where(and(within, gt(directMessage.sequence, around)))
          .orderBy(asc(directMessage.sequence)).limit(query.limit - older.length).all();
        rows = [...older, ...newer];
      } else if (query.afterSequence !== undefined) {
        rows = tx.select().from(directMessage).where(and(within, gt(directMessage.sequence, query.afterSequence)))
          .orderBy(asc(directMessage.sequence)).limit(query.limit).all();
      } else {
        rows = tx.select().from(directMessage).where(and(
          within, query.beforeSequence === undefined ? undefined : lt(directMessage.sequence, query.beforeSequence),
        )).orderBy(desc(directMessage.sequence)).limit(query.limit).all().reverse();
      }
      const first = rows.at(0)?.sequence;
      const last = rows.at(-1)?.sequence;
      return {
        items: rows.map((row) => this.project(tx, member, row)),
        hasOlder: first !== undefined && tx.select({ id: directMessage.id }).from(directMessage).where(and(within, lt(directMessage.sequence, first))).get() !== undefined,
        hasNewer: last !== undefined && tx.select({ id: directMessage.id }).from(directMessage).where(and(within, gt(directMessage.sequence, last))).get() !== undefined,
        changeCursor: conversation.changeHead,
        feedHead: conversation.messageHead,
        viewerMembershipId: member.id,
        readSequence: readPosition,
        firstUnreadSequence,
        unreadCount,
        photosEnabled: this.blockedReason(tx, participant) === null && photosShown(member),
      };
    });
  }

  create(accountId: string, communityId: string, conversationId: string, operationKey: string, input: CreateDirectMessage): DirectMessage {
    const requestFingerprint = fingerprint(input);
    const result = this.db.transaction((tx) => {
      const participant = this.participant(tx, accountId, communityId, conversationId);
      const { member, conversation } = participant;
      const original = tx.select().from(directMessage).where(and(
        inConversation(conversation), eq(directMessage.authorId, member.id), eq(directMessage.createOperationKey, operationKey),
      )).get();
      // A retry after a lost response returns the message as it is now, even once it has been removed.
      if (original) {
        if (original.createFingerprint !== requestFingerprint) throw new ConflictException({ code: "CREATE_OPERATION_CONFLICT" });
        return { message: this.project(tx, member, original), participant: undefined };
      }
      if (input.photoId) requirePhotos(member.community, "direct-message-photos");
      this.requireSending(tx, participant);
      if (input.quoteMessageId) {
        const quote = this.message(tx, participant, input.quoteMessageId);
        if (!quote || quote.removedAt) throw missingDirectMessage();
      }
      const now = new Date();
      const sequence = conversation.messageHead + 1;
      tx.update(directConversation).set({ messageHead: sequence, lastActivityAt: now })
        .where(and(eq(directConversation.communityId, communityId), eq(directConversation.id, conversation.id))).run();
      const row = tx.insert(directMessage).values({
        id: randomUUID(), communityId, conversationId: conversation.id, authorId: member.id, createOperationKey: operationKey,
        createFingerprint: requestFingerprint, sequence, body: input.poll?.question ?? (input.body || null),
        ...(input.poll ? { poll: newChatPoll(input.poll) } : {}),
        ...(input.quoteMessageId ? { quoteMessageId: input.quoteMessageId } : {}), createdAt: now, updatedAt: now,
      }).returning().get();
      if (input.photoId) this.photos.claim(tx, "direct", communityId, member.id, input.photoId, row.id);
      recordChange(tx, conversation, "created", row);
      this.push(tx, { communityId, recipientId: participant.otherId, actorId: member.id, messageId: row.id }, now);
      return { message: this.project(tx, member, row), participant };
    }, { behavior: "immediate" });
    if (result.participant) {
      this.notifyBoth(result.participant);
      const { member, conversation } = result.participant;
      // Only the other participant hears it, and not one who muted the conversation.
      const muted = this.db.select({ one: directMute.memberId }).from(directMute).where(and(
        eq(directMute.communityId, communityId), eq(directMute.conversationId, conversation.id), eq(directMute.memberId, result.participant.otherId),
      )).get();
      this.arrivals.publish({ communityId, messageId: result.message.id, authorMemberId: member.id, audience: muted ? [] : [result.participant.otherId] });
    }
    return result.message;
  }

  edit(accountId: string, communityId: string, conversationId: string, messageId: string, input: EditChatMessage): DirectMessage {
    return this.mutate(accountId, communityId, conversationId, messageId, "edit", input, (tx, participant, row) => {
      if (row.authorId !== participant.member.id || row.poll) throw missingDirectMessage();
      this.requireSending(tx, participant);
      return tx.update(directMessage).set({ body: input.body, version: row.version + 1, updatedAt: new Date() })
        .where(and(inConversation(participant.conversation), eq(directMessage.id, row.id))).returning().get();
    });
  }

  // Removing your own message always works: while blocked, or after the other member left.
  async remove(accountId: string, communityId: string, conversationId: string, messageId: string, input: RemoveDirectMessage): Promise<DirectMessage> {
    const removed = this.mutate(accountId, communityId, conversationId, messageId, "remove", input, (tx, participant, row) => {
      if (row.authorId !== participant.member.id) throw missingDirectMessage();
      const now = new Date();
      const updated = tx.update(directMessage).set({ body: null, poll: null, version: row.version + 1, updatedAt: now, removedAt: now })
        .where(and(inConversation(participant.conversation), eq(directMessage.id, row.id))).returning().get();
      tx.delete(directMessageReaction).where(and(
        eq(directMessageReaction.communityId, row.communityId), eq(directMessageReaction.conversationId, row.conversationId), eq(directMessageReaction.messageId, row.id),
      )).run();
      if (row.poll) {
        tx.delete(directPollVote).where(pollVotes(row)).run();
        tx.delete(directMutation).where(and(eq(directMutation.communityId, communityId), eq(directMutation.conversationId, conversationId),
          eq(directMutation.messageId, messageId), eq(directMutation.kind, "poll"))).run();
      }
      this.photos.release(tx, row.communityId, row.id, now);
      return updated;
    });
    await this.photos.sweep();
    return removed;
  }

  react(accountId: string, communityId: string, conversationId: string, messageId: string, input: SetChatReaction): DirectMessage {
    return this.mutate(accountId, communityId, conversationId, messageId, "reaction", input, (tx, participant, row) => {
      this.requireSending(tx, participant);
      const key = { communityId: row.communityId, conversationId: row.conversationId, messageId: row.id, memberId: participant.member.id, emoji: input.emoji };
      const result = input.active
        ? tx.insert(directMessageReaction).values(key).onConflictDoNothing().run()
        : tx.delete(directMessageReaction).where(and(
          eq(directMessageReaction.communityId, key.communityId), eq(directMessageReaction.conversationId, key.conversationId),
          eq(directMessageReaction.messageId, key.messageId), eq(directMessageReaction.memberId, key.memberId), eq(directMessageReaction.emoji, key.emoji),
        )).run();
      if (result.changes === 0) return row;
      if (row.authorId !== participant.member.id) {
        this.reactionPush(tx, { place: "direct", communityId, messageId, recipientId: row.authorId, actorId: participant.member.id, emoji: input.emoji }, input.active, new Date());
      }
      return tx.update(directMessage).set({ reactionRevision: row.reactionRevision + 1 })
        .where(and(inConversation(participant.conversation), eq(directMessage.id, row.id))).returning().get();
    });
  }

  setPoll(accountId: string, communityId: string, conversationId: string, messageId: string, input: SetChatPoll): DirectMessage {
    return this.mutate(accountId, communityId, conversationId, messageId, "poll", input, (tx, participant, row) => {
      const { member, conversation } = participant;
      if (!row.poll || (input.action === "close" && row.authorId !== member.id && !canAdminister(member.role))) throw missingDirectMessage();
      if (input.action === "vote") this.requireSending(tx, participant);
      const update = updateChatPoll(row.poll, row.pollRevision, input, (optionIndex, revision) => {
        return tx.insert(directPollVote).values({ communityId, conversationId, messageId, memberId: member.id, optionIndex, revision })
          .onConflictDoUpdate({
            target: [directPollVote.communityId, directPollVote.conversationId, directPollVote.messageId, directPollVote.memberId],
            set: { optionIndex, revision }, setWhere: ne(directPollVote.optionIndex, optionIndex),
          }).run().changes > 0;
      });
      if (!update) return row;
      const updated = tx.update(directMessage).set(update).where(and(
        inConversation(conversation), eq(directMessage.id, messageId), isNull(directMessage.removedAt), eq(directMessage.pollRevision, row.pollRevision),
      )).returning().get();
      if (!updated) throw new ConflictException({ code: "CHAT_POLL_CHANGED" });
      return updated;
    });
  }

  changes(accountId: string, communityId: string, conversationId: string, query: ChatChangesQuery): DirectChanges {
    return this.db.transaction((tx) => {
      const { member, conversation } = this.participant(tx, accountId, communityId, conversationId);
      const capturedCursor = query.through ?? conversation.changeHead;
      if (capturedCursor > conversation.changeHead || query.after > capturedCursor) throw new BadRequestException({ code: "INVALID_CHANGE_CURSOR" });
      const inLog = and(eq(directMessageChange.communityId, communityId), eq(directMessageChange.conversationId, conversation.id));
      const firstAvailable = tx.select({ cursor: directMessageChange.cursor }).from(directMessageChange)
        .where(and(inLog, gt(directMessageChange.cursor, query.after))).orderBy(asc(directMessageChange.cursor)).get()?.cursor;
      const resetRequired = query.after < capturedCursor && firstAvailable !== query.after + 1;
      if (resetRequired) return { changes: [], nextCursor: query.after, capturedCursor, hasMore: false, feedHead: conversation.messageHead, resetRequired };
      const rows = tx.select().from(directMessageChange).where(and(
        inLog, gt(directMessageChange.cursor, query.after), lte(directMessageChange.cursor, capturedCursor),
      )).orderBy(asc(directMessageChange.cursor)).limit(query.limit + 1).all();
      const page = rows.slice(0, query.limit);
      return {
        changes: page.flatMap((change) => {
          const row = tx.select().from(directMessage).where(and(inConversation(conversation), eq(directMessage.id, change.messageId))).get();
          return row ? [{ cursor: change.cursor, kind: change.kind, message: this.project(tx, member, row) }] : [];
        }),
        nextCursor: page.at(-1)?.cursor ?? query.after,
        capturedCursor,
        hasMore: rows.length > query.limit,
        feedHead: conversation.messageHead,
        resetRequired: false,
      };
    });
  }

  read(accountId: string, communityId: string, conversationId: string): ChatReadPosition {
    const { member, conversation } = this.participant(this.db, accountId, communityId, conversationId);
    return { sequence: readSequence(this.db, conversation, member.id) };
  }

  updateRead(accountId: string, communityId: string, conversationId: string, sequence: number): ChatReadPosition {
    const result = this.db.transaction((tx) => {
      const { member, conversation } = this.participant(tx, accountId, communityId, conversationId);
      if (sequence > conversation.messageHead) throw new BadRequestException({ code: "INVALID_READ_POSITION" });
      const current = readSequence(tx, conversation, member.id);
      const next = Math.max(current, sequence);
      tx.insert(directReadPosition).values({ communityId, conversationId: conversation.id, memberId: member.id, sequence: next, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: [directReadPosition.communityId, directReadPosition.conversationId, directReadPosition.memberId],
          set: { sequence: next, updatedAt: new Date() },
        }).run();
      return { position: { sequence: next }, changed: next !== current, member };
    }, { behavior: "immediate" });
    // Only the reader's own devices hear about it.
    if (result.changed) this.wakeups.notify(communityId, [result.member.id], conversationId);
    return result.position;
  }

  // A private flag: the other participant never learns about it.
  setMuted(accountId: string, communityId: string, conversationId: string, muted: boolean): DirectConversation {
    const result = this.db.transaction((tx) => {
      const { member, conversation } = this.participant(tx, accountId, communityId, conversationId);
      const key = { communityId, conversationId: conversation.id, memberId: member.id };
      const changes = muted
        ? tx.insert(directMute).values(key).onConflictDoNothing().run().changes
        : tx.delete(directMute).where(and(
          eq(directMute.communityId, communityId), eq(directMute.conversationId, conversation.id), eq(directMute.memberId, member.id),
        )).run().changes;
      return { conversation: this.projectConversation(tx, member, conversation), changed: changes > 0, member };
    }, { behavior: "immediate" });
    if (result.changed) this.wakeups.notify(communityId, [result.member.id], conversationId);
    return result.conversation;
  }

  // Either participant may block the other. Only the blocker can see it; the other member sees sending as
  // unavailable, exactly as when a member leaves, and receives only the generic conversation wakeup.
  setBlocked(accountId: string, communityId: string, conversationId: string, blocked: boolean): DirectConversation {
    const result = this.db.transaction((tx) => {
      const participant = this.participant(tx, accountId, communityId, conversationId);
      const { member, conversation } = participant;
      const changes = blocked
        ? tx.insert(directBlock).values({ communityId, conversationId: conversation.id, blockerId: member.id, createdAt: new Date() }).onConflictDoNothing().run().changes
        : tx.delete(directBlock).where(and(
          eq(directBlock.communityId, communityId), eq(directBlock.conversationId, conversation.id), eq(directBlock.blockerId, member.id),
        )).run().changes;
      if (blocked && changes > 0) {
        this.lifecycle.blocked(tx, { communityId, blockerId: member.id, blockedId: participant.otherId });
      }
      return { conversation: this.projectConversation(tx, member, conversation), changed: changes > 0, participant };
    }, { behavior: "immediate" });
    if (result.changed) this.notifyBoth(result.participant);
    return result.conversation;
  }

  private mutate(
    accountId: string,
    communityId: string,
    conversationId: string,
    messageId: string,
    kind: keyof typeof mutationChanges,
    input: EditChatMessage | RemoveDirectMessage | SetChatReaction | SetChatPoll,
    apply: (tx: Transaction, participant: Participant, row: MessageRow) => MessageRow,
  ): DirectMessage {
    const requestFingerprint = fingerprint({ kind, ...input });
    const result = this.db.transaction((tx) => {
      const participant = this.participant(tx, accountId, communityId, conversationId);
      const { member, conversation } = participant;
      const receipt = tx.select().from(directMutation).where(and(
        eq(directMutation.communityId, communityId), eq(directMutation.conversationId, conversation.id),
        eq(directMutation.memberId, member.id), eq(directMutation.operationKey, input.operationKey),
      )).get();
      if (receipt) {
        if (receipt.messageId !== messageId || receipt.kind !== kind || receipt.fingerprint !== requestFingerprint) {
          throw new ConflictException({ code: "MUTATION_OPERATION_CONFLICT" });
        }
        const replay = this.message(tx, participant, messageId);
        if (!replay) throw missingDirectMessage();
        return { message: this.project(tx, member, replay), participant: undefined };
      }
      const row = this.message(tx, participant, messageId);
      if (!row || ((kind === "reaction" || kind === "poll") && row.removedAt)) throw missingDirectMessage();
      if (row.removedAt || ("expectedVersion" in input && row.version !== input.expectedVersion)) {
        throw new ConflictException({ code: "CHAT_VERSION_CONFLICT" });
      }
      const updated = apply(tx, participant, row);
      const changed = updated !== row && (kind !== "poll" || (updated.poll && pollShowsTotals(updated.poll)));
      if (changed) recordChange(tx, conversation, mutationChanges[kind], updated);
      tx.insert(directMutation).values({
        communityId, conversationId: conversation.id, memberId: member.id, messageId, operationKey: input.operationKey, kind, fingerprint: requestFingerprint,
      }).run();
      return { message: this.project(tx, member, updated), participant: changed ? participant : undefined };
    }, { behavior: "immediate" });
    if (result.participant) this.notifyBoth(result.participant);
    return result.message;
  }

  // Sending, editing, and reacting need the other member active and no block either way.
  private sendBlockedReason(db: ReadDatabase, conversation: ConversationRow, otherActive: boolean): DirectSendBlockedReason | null {
    const blocked = db.select({ blockerId: directBlock.blockerId }).from(directBlock).where(and(
      eq(directBlock.communityId, conversation.communityId), eq(directBlock.conversationId, conversation.id),
    )).get();
    return !otherActive || blocked ? "unavailable" : null;
  }

  private blockedReason(db: ReadDatabase, participant: Participant) {
    const otherActive = activeProfile(db, participant.member.communityId, participant.otherId) !== null;
    return this.sendBlockedReason(db, participant.conversation, otherActive);
  }

  private requireSending(db: ReadDatabase, participant: Participant) {
    const reason = this.blockedReason(db, participant);
    if (reason) throw sendBlocked();
  }

  private notifyBoth({ member, conversation }: Participant) {
    this.wakeups.notify(member.communityId, [conversation.lowMemberId, conversation.highMemberId], conversation.id);
  }

  private projectConversation(db: ReadDatabase, member: Member, conversation: ConversationRow): DirectConversation {
    const otherId = conversation.lowMemberId === member.id ? conversation.highMemberId : conversation.lowMemberId;
    const profile = activeProfile(db, conversation.communityId, otherId);
    const reason = this.sendBlockedReason(db, conversation, profile !== null);
    const muted = db.select({ memberId: directMute.memberId }).from(directMute).where(and(
      eq(directMute.communityId, conversation.communityId), eq(directMute.conversationId, conversation.id), eq(directMute.memberId, member.id),
    )).get();
    const blockedByMe = db.select({ blockerId: directBlock.blockerId }).from(directBlock).where(and(
      eq(directBlock.communityId, conversation.communityId), eq(directBlock.conversationId, conversation.id), eq(directBlock.blockerId, member.id),
    )).get();
    const lastMessage = this.lastMessage(db, member, conversation);
    return {
      id: conversation.id,
      otherMember: { membershipId: otherId, displayName: profile?.displayName ?? null, photoVersion: profile?.photoVersion ?? null },
      lastActivityAt: conversation.lastActivityAt.toISOString(),
      unreadCount: db.select({ value: count() }).from(directMessage)
        .where(unreadMessages(conversation, member.id, readSequence(db, conversation, member.id))).get()?.value ?? 0,
      muted: muted !== undefined,
      blockedByMe: blockedByMe !== undefined,
      canSend: reason === null,
      sendBlockedReason: reason,
      ...(lastMessage ? { lastMessage } : {}),
    };
  }

  // The viewer is one of the two participants, the only people a conversation is projected for.
  private lastMessage(db: ReadDatabase, viewer: Member, conversation: ConversationRow): DirectLastMessage | undefined {
    const row = db.select().from(directMessage).where(inConversation(conversation)).orderBy(desc(directMessage.sequence)).limit(1).get();
    if (!row) return undefined;
    const isOwn = row.authorId === viewer.id;
    if (row.removedAt) return { kind: "removed", isOwn };
    if (row.poll) return { kind: "poll", isOwn };
    if (row.body !== null) return { kind: "text", isOwn, text: messageFirstLine(row.body, directLastLineLength) };
    return { kind: photosShown(viewer) && this.photos.size(db, row.communityId, row.id) ? "photo" : "photo-unavailable", isOwn };
  }

  // A quote reads as the message's text, or as Photo when the message is a photo alone. Null, so the quote is unavailable,
  // when nothing of the message can be shown: a photo alone while photos are off.
  private quoteExcerpt(db: ReadDatabase, viewer: Member, row: MessageRow) {
    if (row.body !== null) return messageExcerpt(row.body, chatQuoteExcerptLength);
    return photosShown(viewer) && this.photos.size(db, row.communityId, row.id) ? chatPhotoQuote : null;
  }

  private project(db: ReadDatabase, viewer: Member, row: MessageRow): DirectMessage {
    const viewerId = viewer.id;
    const quoteRow = !row.removedAt && row.quoteMessageId ? db.select().from(directMessage).where(and(
      eq(directMessage.communityId, row.communityId), eq(directMessage.conversationId, row.conversationId), eq(directMessage.id, row.quoteMessageId),
    )).get() : undefined;
    const reactions = row.removedAt ? [] : db.select({
      emoji: directMessageReaction.emoji, count: count(),
      isOwn: sql`max(case when ${directMessageReaction.memberId} = ${viewerId} then 1 else 0 end)`.mapWith(Boolean),
    }).from(directMessageReaction).where(and(
      eq(directMessageReaction.communityId, row.communityId), eq(directMessageReaction.conversationId, row.conversationId),
      eq(directMessageReaction.messageId, row.id),
    )).groupBy(directMessageReaction.emoji).all();
    const quoteBody = !quoteRow || quoteRow.removedAt ? null : this.quoteExcerpt(db, viewer, quoteRow);
    const photo = row.removedAt ? null : this.photos.size(db, row.communityId, row.id);
    const shown = photosShown(viewer);
    const poll = !row.removedAt && row.poll ? this.projectPoll(db, viewer, row, row.poll) : undefined;
    return {
      id: row.id,
      conversationId: row.conversationId,
      sequence: row.sequence,
      version: row.version,
      body: row.body,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      isOwn: row.authorId === viewerId,
      edited: row.version > 1 && !row.removedAt,
      removed: row.removedAt !== null,
      photo: shown ? photo : null,
      ...(poll ? { poll } : {}),
      ...(photo && !shown ? { photoHidden: true as const } : {}),
      quote: row.removedAt ? null : row.quoteMessageId ? {
        messageId: row.quoteMessageId,
        version: quoteRow?.version ?? 1,
        body: quoteBody,
        edited: (quoteRow?.version ?? 1) > 1 && !quoteRow?.removedAt,
        unavailable: quoteBody === null,
      } : null,
      reactionRevision: row.reactionRevision,
      reactions,
    };
  }

  private projectPoll(db: ReadDatabase, viewer: Member, row: MessageRow, poll: NonNullable<MessageRow["poll"]>) {
    const tally = db.select({
      optionIndex: directPollVote.optionIndex, count: count(),
      viewerRevision: sql<number>`max(case when ${directPollVote.memberId} = ${viewer.id} then ${directPollVote.revision} else 0 end)`,
    }).from(directPollVote).where(and(pollVotes(row), pollShowsTotals(poll) ? undefined : eq(directPollVote.memberId, viewer.id)))
      .groupBy(directPollVote.optionIndex).all();
    return projectChatPoll(poll, row.pollRevision, row.authorId === viewer.id || canAdminister(viewer.role), tally);
  }
}
