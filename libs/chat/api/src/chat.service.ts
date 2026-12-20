import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, count, desc, eq, exists, gt, inArray, isNotNull, isNull, lt, lte, ne, notInArray, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { ChatSearchQuery, CreateChatMessage, SetChatPin, ChatUnreadSummary } from "#chat/contracts";
import type { ChatChangesQuery, ChatFeed, ChatMeetupCard, ChatMessage, SharedThread, ChatMessagesQuery, ChatPinsQuery, EditChatMessage, RemoveChatMessage, SetChatReaction } from "#contracts/chat";
import type { SetChatPoll } from "#contracts/chat-poll";
import type { MentionSuggestionsQuery } from "#contracts/mention";
import type { DashboardUnreadCommunities } from "#communities/contracts";
import { dashboardCommunityColumns, projectDashboardCommunity } from "#communities/api";
import type { Database, FeatureRow } from "#platform/api";
import { canAdminister, hasAdminPermission } from "#contracts/community";
import { messageExcerpt } from "#contracts/message-markdown";
import { chatMeetupQuote, chatPhotoQuote, chatThreadQuote } from "#chat/contracts";
import { celebrationMilestoneLabel, chatPhotoUnavailable, chatQuoteExcerptLength } from "#contracts/chat";
import { chatCelebration, chatChange, chatFeedHead, chatMessage, chatMessageMeetup, chatMessageThread, chatMutation, chatPollVote, chatReaction, chatReadPosition } from "./schema.js";
import { meetup } from "#meetups/api";
import { profileDateField } from "#profile-dates/api";
import { ChatPhotoFiles } from "./chat-photo-files.js";
import { claimedPhoto, claimPhoto, livePhoto, releasePhoto } from "./chat-photo-records.js";
import { ChatFeedWakeups, recordChatChange, reserveSequence } from "./feed-changes.js";
import { chatMentionAliases, clearChatMentions, readChatMentions, replaceChatMentions } from "./mentions.js";
import { CHAT_SHAREABLES, chatShareable, ChatArrivals, encodePageCursor, fingerprint, mentionSuggestions, noMentions, pageCursor, REACTION_PUSH, requirePhotos, resolveMentions } from "#messaging/api";
import type { AnyChatShareable, ReactionPush } from "#messaging/api";
import { CHAT_POST_PUSH } from "./chat-push.js";
import type { ChatPostPush } from "./chat-push.js";
import { newChatPoll, pollShowsTotals, projectChatPoll, updateChatPoll } from "#messaging/api";
import { activeCommunityMember, CommunityWakeups, DATABASE, featureEnabled, MemberVisibility, photoVersion, recordCommunityActivity, requireFeature, storedAdminPermissions } from "#platform/api";
import { community, communityLogo, memberPhoto, membership, user } from "#platform/api/schema";
import { visibleRoundup } from "./daily-roundup.js";

type ReadDatabase = Pick<Database, "select">;
type MessageRow = typeof chatMessage.$inferSelect;

const mutationChanges = {
  edit: "edited", remove: "removed", reaction: "reaction-updated", pin: "pin-updated", poll: "poll-updated",
} as const;

function pollVotes(row: MessageRow) {
  return and(eq(chatPollVote.communityId, row.communityId), eq(chatPollVote.feed, row.feed), eq(chatPollVote.messageId, row.id));
}

// A message's author: the member's name and, when they have one, the version of their profile photo.
function messageAuthor(db: ReadDatabase, row: { communityId: string; authorId: string }) {
  const author = db.select({ id: membership.id, accountId: membership.accountId, displayName: membership.displayName, storageKey: memberPhoto.storageKey }).from(membership)
    .leftJoin(memberPhoto, eq(memberPhoto.membershipId, membership.id)).where(and(
      eq(membership.communityId, row.communityId), eq(membership.id, row.authorId),
    )).get();
  if (!author) return null;
  const { id, displayName, storageKey, accountId } = author;
  if (accountId === null) return displayName === "Deleted member" ? { id, displayName, deleted: true as const } : null;
  return { id, displayName, photoVersion: storageKey === null ? null : photoVersion(storageKey) };
}
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type MemberRow = typeof membership.$inferSelect;
// The active member with the community's row, which the membership check loads in the same query: what a shared item's feature needs to check its switch.
type Member = MemberRow & { accountId: string; community: typeof community.$inferSelect };

function missingMessage() {
  return new NotFoundException({ code: "CHAT_MESSAGE_NOT_FOUND" });
}

function unreadMessages(
  communityId: string | typeof membership.communityId,
  feed: ChatFeed,
  memberId: string | typeof membership.id,
  readSequence: number | SQL<number>,
) {
  return and(
    eq(chatMessage.communityId, communityId), eq(chatMessage.feed, feed), gt(chatMessage.sequence, readSequence),
    ne(chatMessage.authorId, memberId), isNull(chatMessage.removedAt), isNull(chatMessage.noticeKind), isNull(chatMessage.cardKind),
    isNull(chatMessage.dailyTipDay), isNull(chatMessage.dailyRoundupDay),
  );
}

// The active member, whatever Chat's switch says. Report review uses it alone, so open reports stay reachable while Chat is off.
function activeMember(db: ReadDatabase, accountId: string, communityId: string): Member {
  const row = db.select({ membership, community }).from(membership).innerJoin(user, eq(user.id, membership.accountId))
    .innerJoin(community, eq(community.id, membership.communityId)).where(and(
      eq(membership.communityId, communityId),
      eq(membership.accountId, accountId),
      activeCommunityMember(),
    )).get();
  if (!row) throw new NotFoundException({ code: "COMMUNITY_NOT_FOUND" });
  return { ...row.membership, accountId, community: row.community };
}

// The one access check for Chat: an active member, in a community with Chat on. Off answers as a missing community does (decision 22).
function requireMember(db: ReadDatabase, accountId: string, communityId: string): Member {
  const member = activeMember(db, accountId, communityId);
  requireFeature(member.community, "chat");
  return member;
}

// The access check for one feed: Announcements is a switch of its own, and off answers as Chat off does.
function requireFeedMember(db: ReadDatabase, accountId: string, communityId: string, feed: ChatFeed): Member {
  const member = requireMember(db, accountId, communityId);
  if (feed === "announcements") requireFeature(member.community, "announcements");
  return member;
}

// Photos in Community Chat is a switch; photos in Announcements follow Announcements alone.
function photosShown(features: FeatureRow, feed: ChatFeed) {
  return feed === "announcements" || featureEnabled(features, "chat-photos");
}

type FeedFloors = Record<ChatFeed, number>;

// The highest sequence in each feed that this membership may not see (0 when it can read everything),
// captured once, when the membership joined.
export function historyFloors(db: ReadDatabase, communityId: string, memberId: string): FeedFloors {
  const floors: FeedFloors = { community: 0, announcements: 0 };
  for (const row of db.select({ feed: chatReadPosition.feed, floor: chatReadPosition.historyFloor }).from(chatReadPosition).where(and(
    eq(chatReadPosition.communityId, communityId), eq(chatReadPosition.memberId, memberId),
  )).all()) floors[row.feed] = row.floor ?? 0;
  return floors;
}

// The one visibility rule for Chat reads: a message at or below the member's floor does not exist for them.
export function visible(floors: FeedFloors) {
  return or(
    and(eq(chatMessage.feed, "community"), gt(chatMessage.sequence, floors.community)),
    and(eq(chatMessage.feed, "announcements"), gt(chatMessage.sequence, floors.announcements)),
  );
}

// Automatic posts follow their switches: join notices, attendance notices, celebrations, daily tips, and daily roundups
// are neither listed, sent as changes, quoted, nor found while their feature is off, and they return with it. Built from the
// community row in the application, so no SQL reads the switches.
function postsShown(features: FeatureRow) {
  const hiddenNotices = [
    ...(featureEnabled(features, "join-notices") ? [] : ["member-joined" as const]),
    ...(featureEnabled(features, "attendance-notices") ? [] : ["meetup-attendance" as const]),
  ];
  return and(
    hiddenNotices.length === 0 ? undefined : or(isNull(chatMessage.noticeKind), notInArray(chatMessage.noticeKind, hiddenNotices)),
    featureEnabled(features, "celebrations") ? undefined : isNull(chatMessage.cardKind),
    featureEnabled(features, "daily-tip") ? undefined : isNull(chatMessage.dailyTipDay),
    featureEnabled(features, "daily-roundup") ? undefined : isNull(chatMessage.dailyRoundupDay),
  );
}

// What the timeline lists: visible entries whose automatic posts are shown, minus removed notices. A removed notice has no
// tombstone; it survives only in the change feed, so clients that had shown it can drop it.
function listed(floors: FeedFloors, features: FeatureRow) {
  return and(visible(floors), or(isNull(chatMessage.noticeKind), isNull(chatMessage.removedAt)), postsShown(features));
}

function readSequence(db: ReadDatabase, communityId: string, feed: ChatFeed, memberId: string) {
  return db.select({ sequence: chatReadPosition.sequence }).from(chatReadPosition).where(and(
    eq(chatReadPosition.communityId, communityId), eq(chatReadPosition.feed, feed), eq(chatReadPosition.memberId, memberId),
  )).get()?.sequence ?? 0;
}

// The one unread-count rule per feed: after the read position and the history floor, not the member's own, not removed.
// Announcements off counts nothing there.
export function unreadCounts(db: ReadDatabase, member: MemberRow & { community: FeatureRow }): ChatUnreadSummary {
  const floors = historyFloors(db, member.communityId, member.id);
  const total = (feed: ChatFeed) => db.select({ value: count() }).from(chatMessage).where(and(
    unreadMessages(member.communityId, feed, member.id, Math.max(readSequence(db, member.communityId, feed, member.id), floors[feed])), visible(floors),
  )).get()?.value ?? 0;
  return { announcements: featureEnabled(member.community, "announcements") ? total("announcements") : 0, community: total("community") };
}

// The communities of these memberships that have unread messages in the feed, for the Communities Dashboard: the same rule as
// unreadCounts, in one query. Core passes active memberships of communities where Chat is on, and the caller drops Announcements'
// when that switch is off. Name order, then slug.
export function unreadCommunities(db: ReadDatabase, memberIds: readonly string[], feed: ChatFeed): DashboardUnreadCommunities {
  if (memberIds.length === 0) return [];
  const unread = db.select({ id: chatMessage.id }).from(chatMessage).where(unreadMessages(
    membership.communityId, feed, membership.id,
    sql<number>`max(coalesce(${chatReadPosition.sequence}, 0), coalesce(${chatReadPosition.historyFloor}, 0))`,
  ));
  return db.select(dashboardCommunityColumns).from(membership)
    .innerJoin(community, eq(community.id, membership.communityId))
    .leftJoin(communityLogo, eq(communityLogo.communityId, community.id))
    .leftJoin(chatReadPosition, and(
      eq(chatReadPosition.communityId, membership.communityId),
      eq(chatReadPosition.feed, feed),
      eq(chatReadPosition.memberId, membership.id),
    ))
    .where(and(inArray(membership.id, memberIds), exists(unread)))
    .orderBy(asc(sql`${community.name} collate nocase`), asc(community.slug)).all().map(projectDashboardCommunity);
}

@Injectable()
export class ChatService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CHAT_SHAREABLES) private readonly shareables: readonly AnyChatShareable[],
    @Inject(ChatFeedWakeups) private readonly wakeups: ChatFeedWakeups,
    @Inject(ChatPhotoFiles) private readonly photoFiles: ChatPhotoFiles,
    @Inject(ChatArrivals) private readonly arrivals: ChatArrivals,
    @Inject(MemberVisibility) private readonly visibility: MemberVisibility,
    @Inject(CHAT_POST_PUSH) private readonly postPush: ChatPostPush,
    @Inject(REACTION_PUSH) private readonly reactionPush: ReactionPush,
    @Inject(CommunityWakeups) private readonly pages: CommunityWakeups,
  ) {}

  subscribe(communityId: string, feed: ChatFeed, listener: () => void) {
    return this.wakeups.subscribe(communityId, feed, listener);
  }

  access(accountId: string, communityId: string, db: ReadDatabase = this.db) {
    return requireMember(db, accountId, communityId);
  }

  // Access to one feed: Announcements off answers as Chat off does.
  feedAccess(accountId: string, communityId: string, feed: ChatFeed, db: ReadDatabase = this.db) {
    return requireFeedMember(db, accountId, communityId, feed);
  }

  // The active member whether or not Chat is on: for reviewing reports already made, which stay reachable while Chat is off.
  member(accountId: string, communityId: string, db: ReadDatabase = this.db) {
    return activeMember(db, accountId, communityId);
  }

  // The message as this member would read it in the timeline, or null when it is missing, in another
  // community, or at or below the member's history floor. Reports use it so they see exactly what a read sees.
  visibleMessage(db: ReadDatabase, member: Member, feed: ChatFeed, messageId: string): ChatMessage | null {
    const floors = historyFloors(db, member.communityId, member.id);
    const row = db.select().from(chatMessage).where(and(
      eq(chatMessage.communityId, member.communityId), eq(chatMessage.feed, feed), eq(chatMessage.id, messageId), visible(floors),
      isNull(chatMessage.noticeKind), isNull(chatMessage.cardKind), isNull(chatMessage.dailyTipDay), isNull(chatMessage.dailyRoundupDay),
    )).get();
    return row ? this.project(db, member, floors, row) : null;
  }

  head(accountId: string, communityId: string, feed: ChatFeed) {
    requireFeedMember(this.db, accountId, communityId, feed);
    return this.db.select().from(chatFeedHead).where(and(
      eq(chatFeedHead.communityId, communityId), eq(chatFeedHead.feed, feed),
    )).get()?.changeHead ?? 0;
  }

  unreadSummary(accountId: string, communityId: string): ChatUnreadSummary {
    return this.db.transaction((tx) => unreadCounts(tx, requireMember(tx, accountId, communityId)));
  }

  messages(accountId: string, communityId: string, feed: ChatFeed, query: ChatMessagesQuery) {
    return this.db.transaction((tx) => {
      const member = requireFeedMember(tx, accountId, communityId, feed);
      const head = tx.select().from(chatFeedHead).where(and(
        eq(chatFeedHead.communityId, communityId), eq(chatFeedHead.feed, feed),
      )).get() ?? { messageHead: 0, changeHead: 0 };
      const floors = historyFloors(tx, communityId, member.id);
      const features = member.community;
      const readPosition = readSequence(tx, communityId, feed, member.id);
      const unreadWhere = and(unreadMessages(communityId, feed, member.id, Math.max(readPosition, floors[feed])), visible(floors));
      const firstUnreadSequence = tx.select({ sequence: chatMessage.sequence }).from(chatMessage)
        .where(unreadWhere).orderBy(asc(chatMessage.sequence)).limit(1).get()?.sequence ?? null;
      const unreadCount = tx.select({ value: count() }).from(chatMessage).where(unreadWhere).get()?.value ?? 0;
      let rows: Array<typeof chatMessage.$inferSelect>;
      if (query.around || (query.beforeSequence === undefined && query.afterSequence === undefined && firstUnreadSequence !== null)) {
        const around = query.around
          ? tx.select({ sequence: chatMessage.sequence }).from(chatMessage).where(and(
              eq(chatMessage.communityId, communityId), eq(chatMessage.feed, feed), eq(chatMessage.id, query.around), listed(floors, features),
            )).get()?.sequence
          : firstUnreadSequence ?? undefined;
        if (around === undefined) throw missingMessage();
        const before = Math.floor((query.limit - 1) / 2);
        const older = tx.select().from(chatMessage).where(and(
          eq(chatMessage.communityId, communityId), eq(chatMessage.feed, feed), lte(chatMessage.sequence, around), listed(floors, features),
        )).orderBy(desc(chatMessage.sequence)).limit(before + 1).all().reverse();
        const newer = tx.select().from(chatMessage).where(and(
          eq(chatMessage.communityId, communityId), eq(chatMessage.feed, feed), gt(chatMessage.sequence, around), listed(floors, features),
        )).orderBy(asc(chatMessage.sequence)).limit(query.limit - older.length).all();
        rows = [...older, ...newer];
      } else if (query.afterSequence !== undefined) {
        rows = tx.select().from(chatMessage).where(and(
          eq(chatMessage.communityId, communityId), eq(chatMessage.feed, feed), gt(chatMessage.sequence, query.afterSequence), listed(floors, features),
        )).orderBy(asc(chatMessage.sequence)).limit(query.limit).all();
      } else {
        rows = tx.select().from(chatMessage).where(and(
          eq(chatMessage.communityId, communityId), eq(chatMessage.feed, feed),
          query.beforeSequence === undefined ? undefined : lt(chatMessage.sequence, query.beforeSequence), listed(floors, features),
        )).orderBy(desc(chatMessage.sequence)).limit(query.limit).all().reverse();
      }
      const first = rows.at(0)?.sequence;
      const last = rows.at(-1)?.sequence;
      return {
        items: rows.map((row) => this.project(tx, member, floors, row)),
        hasOlder: first !== undefined && tx.select({ id: chatMessage.id }).from(chatMessage).where(and(
          eq(chatMessage.communityId, communityId), eq(chatMessage.feed, feed), lt(chatMessage.sequence, first), listed(floors, features),
        )).get() !== undefined,
        hasNewer: last !== undefined && tx.select({ id: chatMessage.id }).from(chatMessage).where(and(
          eq(chatMessage.communityId, communityId), eq(chatMessage.feed, feed), gt(chatMessage.sequence, last), listed(floors, features),
        )).get() !== undefined,
        changeCursor: head.changeHead,
        feedHead: head.messageHead,
        viewerMembershipId: member.id,
        readSequence: readPosition,
        firstUnreadSequence,
        unreadCount,
        photosEnabled: this.canPost(member, feed) && photosShown(member.community, feed),
      };
    });
  }

  search(accountId: string, communityId: string, query: ChatSearchQuery) {
    return this.db.transaction((tx) => {
      const member = requireMember(tx, accountId, communityId);
      const floors = historyFloors(tx, communityId, member.id);
      const cursor = pageCursor(query.cursor, communityId, "search", query.q);
      const changeCursors = {
        community: tx.select({ head: chatFeedHead.changeHead }).from(chatFeedHead).where(and(eq(chatFeedHead.communityId, communityId), eq(chatFeedHead.feed, "community"))).get()?.head ?? 0,
        announcements: tx.select({ head: chatFeedHead.changeHead }).from(chatFeedHead).where(and(eq(chatFeedHead.communityId, communityId), eq(chatFeedHead.feed, "announcements"))).get()?.head ?? 0,
      };
      // SQLite lower() folds ASCII; instr treats percent and underscore as literal text.
      const rows = tx.select().from(chatMessage).where(and(
        eq(chatMessage.communityId, communityId), visible(floors), isNull(chatMessage.removedAt),
        isNull(chatMessage.noticeKind), isNull(chatMessage.cardKind), isNull(chatMessage.dailyTipDay), isNull(chatMessage.dailyRoundupDay), isNotNull(chatMessage.body),
        // Announcements off leaves its posts out of search.
        featureEnabled(member.community, "announcements") ? undefined : eq(chatMessage.feed, "community"),
        sql`instr(lower(${chatMessage.body}), lower(${query.q})) > 0`,
        cursor ? or(lt(chatMessage.createdAt, new Date(cursor.at)), and(eq(chatMessage.createdAt, new Date(cursor.at)), lt(chatMessage.id, cursor.id))) : undefined,
      )).orderBy(desc(chatMessage.createdAt), desc(chatMessage.id)).limit(query.limit + 1).all();
      const items = rows.slice(0, query.limit);
      const last = items.at(-1);
      return {
        items: items.map((row) => this.project(tx, member, floors, row)),
        nextCursor: rows.length > query.limit && last ? encodePageCursor({ communityId, scope: "search", key: query.q, at: last.createdAt.getTime(), id: last.id }) : null,
        changeCursors,
      };
    });
  }

  pins(accountId: string, communityId: string, feed: ChatFeed, query: ChatPinsQuery) {
    return this.db.transaction((tx) => {
      const member = requireFeedMember(tx, accountId, communityId, feed);
      const floors = historyFloors(tx, communityId, member.id);
      const cursor = pageCursor(query.cursor, communityId, "pins", feed);
      const changeCursor = tx.select({ head: chatFeedHead.changeHead }).from(chatFeedHead).where(and(
        eq(chatFeedHead.communityId, communityId), eq(chatFeedHead.feed, feed),
      )).get()?.head ?? 0;
      const rows = tx.select().from(chatMessage).where(and(
        eq(chatMessage.communityId, communityId), eq(chatMessage.feed, feed), visible(floors), isNull(chatMessage.removedAt),
        isNull(chatMessage.noticeKind), isNull(chatMessage.cardKind), isNull(chatMessage.dailyTipDay), isNull(chatMessage.dailyRoundupDay), isNotNull(chatMessage.pinnedAt),
        cursor ? or(lt(chatMessage.pinnedAt, new Date(cursor.at)), and(eq(chatMessage.pinnedAt, new Date(cursor.at)), lt(chatMessage.id, cursor.id))) : undefined,
      )).orderBy(desc(chatMessage.pinnedAt), desc(chatMessage.id)).limit(query.limit + 1).all();
      const items = rows.slice(0, query.limit);
      const last = items.at(-1);
      return {
        items: items.map((row) => this.project(tx, member, floors, row)),
        nextCursor: rows.length > query.limit && last?.pinnedAt ? encodePageCursor({ communityId, scope: "pins", key: feed, at: last.pinnedAt.getTime(), id: last.id }) : null,
        changeCursor,
      };
    });
  }

  create(accountId: string, communityId: string, feed: ChatFeed, operationKey: string, input: CreateChatMessage): ChatMessage {
    const requestFingerprint = fingerprint(input);
    const result = this.db.transaction((tx) => {
      const member = requireFeedMember(tx, accountId, communityId, feed);
      const floors = historyFloors(tx, communityId, member.id);
      this.requirePosting(member, feed);
      const original = tx.select().from(chatMessage).where(and(
        eq(chatMessage.communityId, communityId), eq(chatMessage.feed, feed),
        eq(chatMessage.authorId, member.id), eq(chatMessage.createOperationKey, operationKey),
      )).get();
      if (original) {
        if (original.createFingerprint !== requestFingerprint) throw new ConflictException({ code: "CREATE_OPERATION_CONFLICT" });
        return { message: this.project(tx, member, floors, original), changed: false, authorMemberId: member.id };
      }
      let meetupId = input.meetupId;
      if (meetupId) {
        if (feed !== "community") throw new BadRequestException({ code: "CHAT_MEETUP_NOT_ALLOWED" });
        const sharing = chatShareable(this.shareables, "meetup");
        if (!sharing) throw new NotFoundException({ code: "CHAT_SHARE_UNAVAILABLE" });
        meetupId = sharing.requireShareable(tx, { accountId, community: member.community }, meetupId) ?? meetupId;
      }
      if (input.threadId) {
        if (feed !== "community") throw new BadRequestException({ code: "CHAT_THREAD_NOT_ALLOWED" });
        const sharing = chatShareable(this.shareables, "thread");
        if (!sharing) throw new NotFoundException({ code: "CHAT_SHARE_UNAVAILABLE" });
        sharing.requireShareable(tx, { accountId, community: member.community }, input.threadId);
      }
      if (input.meetupPhotoId) {
        if (feed !== "community") throw new BadRequestException({ code: "CHAT_MEETUP_PHOTO_NOT_ALLOWED" });
        const sharing = chatShareable(this.shareables, "meetup-photo");
        if (!sharing) throw new NotFoundException({ code: "CHAT_SHARE_UNAVAILABLE" });
        sharing.requireShareable(tx, { accountId, community: member.community }, input.meetupPhotoId);
      }
      if (input.quoteMessageId) {
        const quote = tx.select().from(chatMessage).where(and(
          eq(chatMessage.communityId, communityId), eq(chatMessage.feed, feed), eq(chatMessage.id, input.quoteMessageId), visible(floors), postsShown(member.community),
        )).get();
        if (!quote || quote.removedAt || quote.noticeKind || quote.dailyTipDay !== null || quote.dailyRoundupDay !== null) throw missingMessage();
      }
      if (input.photoId) this.requirePhotos(member, feed);
      const spans = resolveMentions(tx, { communityId, body: input.body, author: member, place: feed });
      const nextSequence = reserveSequence(tx, communityId, feed);
      const now = new Date();
      const row = tx.insert(chatMessage).values({
        id: randomUUID(), communityId, feed, authorId: member.id, createOperationKey: operationKey,
        createFingerprint: requestFingerprint, sequence: nextSequence, body: input.poll?.question ?? (input.body || null),
        ...(input.poll ? { poll: newChatPoll(input.poll) } : {}),
        meetupPhotoId: input.meetupPhotoId ?? null,
        ...(input.quoteMessageId ? { quoteMessageId: input.quoteMessageId } : {}), createdAt: now, updatedAt: now,
      }).returning().get();
      if (input.photoId) claimPhoto(tx, feed, communityId, member.id, input.photoId, row.id);
      replaceChatMentions(tx, communityId, feed, row.id, spans);
      if (meetupId) tx.insert(chatMessageMeetup).values({ communityId, feed: "community", messageId: row.id, meetupId }).run();
      if (input.threadId) tx.insert(chatMessageThread).values({ communityId, feed: "community", messageId: row.id, threadId: input.threadId }).run();
      recordChatChange(tx, { communityId, feed, kind: "created", messageId: row.id, messageVersion: 1 });
      this.postPush(tx, row, now);
      return { message: this.project(tx, member, floors, row), changed: true, authorMemberId: member.id };
    }, { behavior: "immediate" });
    if (result.changed) {
      this.wakeups.notify(communityId, feed);
      this.pages.notify(communityId, "home");
      this.arrivals.publish({ communityId, messageId: result.message.id, authorMemberId: result.authorMemberId, audience: null });
    }
    return result.message;
  }

  edit(accountId: string, communityId: string, feed: ChatFeed, messageId: string, input: EditChatMessage): ChatMessage {
    return this.mutate(accountId, communityId, feed, messageId, "edit", input, (tx, member, row) => {
      if (row.authorId !== member.id || row.poll || row.meetupPhotoId) throw missingMessage();
      const now = new Date();
      // Resolved again from the new text; the old text of each member mentioned before still resolves while they are active.
      const spans = resolveMentions(tx, {
        communityId, body: input.body, author: member, place: feed, previous: chatMentionAliases(tx, communityId, feed, messageId, row.body),
      });
      const updated = tx.update(chatMessage).set({ body: input.body, version: row.version + 1, updatedAt: now })
        .where(and(eq(chatMessage.communityId, communityId), eq(chatMessage.feed, feed), eq(chatMessage.id, messageId))).returning().get();
      replaceChatMentions(tx, communityId, feed, messageId, spans);
      return updated;
    });
  }

  async remove(accountId: string, communityId: string, feed: ChatFeed, messageId: string, input: RemoveChatMessage): Promise<ChatMessage> {
    const removed = this.mutate(accountId, communityId, feed, messageId, "remove", input, (tx, member, row) => {
      const removesOther = row.authorId !== member.id;
      if (removesOther && !canAdminister(member.role)) throw missingMessage();
      if (removesOther && !input.reason) throw new BadRequestException({ code: "MODERATION_REASON_REQUIRED" });
      const now = new Date();
      const updated = tx.update(chatMessage).set({ body: null, poll: null, version: row.version + 1, updatedAt: now, removedAt: now,
        pinnedAt: null, pinRevision: row.pinnedAt ? row.pinRevision + 1 : row.pinRevision })
        .where(and(eq(chatMessage.communityId, communityId), eq(chatMessage.feed, feed), eq(chatMessage.id, messageId))).returning().get();
      clearChatMentions(tx, communityId, feed, messageId);
      if (feed === "community") tx.delete(chatMessageMeetup).where(and(
        eq(chatMessageMeetup.communityId, communityId), eq(chatMessageMeetup.feed, feed), eq(chatMessageMeetup.messageId, messageId),
      )).run();
      if (feed === "community") tx.delete(chatMessageThread).where(and(
        eq(chatMessageThread.communityId, communityId), eq(chatMessageThread.feed, feed), eq(chatMessageThread.messageId, messageId),
      )).run();
      tx.delete(chatReaction).where(and(eq(chatReaction.communityId, communityId), eq(chatReaction.feed, feed),
        eq(chatReaction.messageId, messageId))).run();
      if (row.poll) {
        tx.delete(chatPollVote).where(pollVotes(row)).run();
        tx.delete(chatMutation).where(and(eq(chatMutation.communityId, communityId), eq(chatMutation.feed, feed),
          eq(chatMutation.messageId, messageId), eq(chatMutation.kind, "poll"))).run();
      }
      if (removesOther && input.reason) recordCommunityActivity(tx, {
        communityId, kind: feed === "announcements" ? "announcement-removed" : "message-removed",
        actorId: member.id, subjectId: row.authorId, reason: input.reason,
      }, now);
      releasePhoto(tx, communityId, messageId, now);
      return updated;
    });
    await this.photoFiles.sweep();
    return removed;
  }

  react(accountId: string, communityId: string, feed: ChatFeed, messageId: string, input: SetChatReaction): ChatMessage {
    return this.mutate(accountId, communityId, feed, messageId, "reaction", input, (tx, member, row) => {
      const { emoji, active } = input;
      const result = active
        ? tx.insert(chatReaction).values({ communityId, feed, messageId, memberId: member.id, emoji }).onConflictDoNothing().run()
        : tx.delete(chatReaction).where(and(eq(chatReaction.communityId, communityId), eq(chatReaction.feed, feed),
          eq(chatReaction.messageId, messageId), eq(chatReaction.memberId, member.id), eq(chatReaction.emoji, emoji))).run();
      if (result.changes === 0) return row;
      if (row.authorId !== member.id) {
        this.reactionPush(tx, { place: feed, communityId, messageId, recipientId: row.authorId, actorId: member.id, emoji }, active, new Date());
      }
      return tx.update(chatMessage).set({ reactionRevision: row.reactionRevision + 1 })
        .where(and(eq(chatMessage.communityId, communityId), eq(chatMessage.feed, feed), eq(chatMessage.id, messageId))).returning().get();
    });
  }

  pin(accountId: string, communityId: string, feed: ChatFeed, messageId: string, input: SetChatPin): ChatMessage {
    return this.mutate(accountId, communityId, feed, messageId, "pin", input, (tx, _member, row) => {
      if ((row.pinnedAt !== null) === input.pinned) return row;
      return tx.update(chatMessage).set({ pinnedAt: input.pinned ? new Date() : null, pinRevision: row.pinRevision + 1 })
        .where(and(eq(chatMessage.communityId, communityId), eq(chatMessage.feed, feed), eq(chatMessage.id, messageId))).returning().get();
    });
  }

  setPoll(accountId: string, communityId: string, feed: ChatFeed, messageId: string, input: SetChatPoll): ChatMessage {
    return this.mutate(accountId, communityId, feed, messageId, "poll", input, (tx, member, row) => {
      if (!row.poll || (input.action === "close" && row.authorId !== member.id && !canAdminister(member.role))) throw missingMessage();
      const update = updateChatPoll(row.poll, row.pollRevision, input, (optionIndex, revision) => {
        return tx.insert(chatPollVote).values({ communityId, feed, messageId, memberId: member.id, optionIndex, revision })
          .onConflictDoUpdate({
            target: [chatPollVote.communityId, chatPollVote.feed, chatPollVote.messageId, chatPollVote.memberId],
            set: { optionIndex, revision }, setWhere: ne(chatPollVote.optionIndex, optionIndex),
          }).run().changes > 0;
      });
      if (!update) return row;
      const updated = tx.update(chatMessage).set(update).where(and(
        eq(chatMessage.communityId, communityId), eq(chatMessage.feed, feed), eq(chatMessage.id, messageId),
        isNull(chatMessage.removedAt), eq(chatMessage.pollRevision, row.pollRevision),
      )).returning().get();
      if (!updated) throw new ConflictException({ code: "CHAT_POLL_CHANGED" });
      return updated;
    });
  }

  // Up to eight active members of this community for the composer's "@" list; the viewer is never offered.
  // Chat only hosts this: the Discussions composer asks it too, so it needs an active member and not Chat.
  mentionSuggestions(accountId: string, communityId: string, query: MentionSuggestionsQuery) {
    const member = activeMember(this.db, accountId, communityId);
    return mentionSuggestions(this.db, communityId, member.id, query);
  }

  changes(accountId: string, communityId: string, feed: ChatFeed, query: ChatChangesQuery) {
    return this.db.transaction((tx) => {
      const member = requireFeedMember(tx, accountId, communityId, feed);
      const floors = historyFloors(tx, communityId, member.id);
      const head = tx.select().from(chatFeedHead).where(and(
        eq(chatFeedHead.communityId, communityId), eq(chatFeedHead.feed, feed),
      )).get() ?? { messageHead: 0, changeHead: 0 };
      const capturedCursor = query.through ?? head.changeHead;
      if (capturedCursor > head.changeHead || query.after > capturedCursor) {
        throw new BadRequestException({ code: "INVALID_CHANGE_CURSOR" });
      }
      const firstAvailable = tx.select({ cursor: chatChange.cursor }).from(chatChange).where(and(
        eq(chatChange.communityId, communityId), eq(chatChange.feed, feed), gt(chatChange.cursor, query.after),
      )).orderBy(asc(chatChange.cursor)).get()?.cursor;
      const resetRequired = query.after < capturedCursor && firstAvailable !== query.after + 1;
      if (resetRequired) return { changes: [], nextCursor: query.after, capturedCursor, hasMore: false, feedHead: head.messageHead, resetRequired };
      const rows = tx.select().from(chatChange).where(and(
        eq(chatChange.communityId, communityId), eq(chatChange.feed, feed),
        gt(chatChange.cursor, query.after), lte(chatChange.cursor, capturedCursor),
      )).orderBy(asc(chatChange.cursor)).limit(query.limit + 1).all();
      const page = rows.slice(0, query.limit);
      return {
        // Changes to messages this member cannot see (automatic posts included while their switch is off) are skipped; the cursor still advances past them.
        changes: page.flatMap((change) => {
          const row = tx.select().from(chatMessage).where(and(
            eq(chatMessage.communityId, communityId), eq(chatMessage.feed, feed), eq(chatMessage.id, change.messageId), visible(floors), postsShown(member.community),
          )).get();
          return row ? [{ cursor: change.cursor, kind: change.kind, message: this.project(tx, member, floors, row) }] : [];
        }),
        nextCursor: page.at(-1)?.cursor ?? query.after,
        capturedCursor,
        hasMore: rows.length > query.limit,
        feedHead: head.messageHead,
        resetRequired: false,
      };
    });
  }

  read(accountId: string, communityId: string, feed: ChatFeed) {
    const member = requireFeedMember(this.db, accountId, communityId, feed);
    return { sequence: readSequence(this.db, communityId, feed, member.id) };
  }

  updateRead(accountId: string, communityId: string, feed: ChatFeed, sequence: number) {
    const { next, reader } = this.db.transaction((tx) => {
      const member = requireFeedMember(tx, accountId, communityId, feed);
      const head = tx.select().from(chatFeedHead).where(and(
        eq(chatFeedHead.communityId, communityId), eq(chatFeedHead.feed, feed),
      )).get()?.messageHead ?? 0;
      if (sequence > head) throw new BadRequestException({ code: "INVALID_READ_POSITION" });
      const current = tx.select().from(chatReadPosition).where(and(
        eq(chatReadPosition.communityId, communityId), eq(chatReadPosition.feed, feed), eq(chatReadPosition.memberId, member.id),
      )).get();
      const next = Math.max(current?.sequence ?? 0, sequence);
      tx.insert(chatReadPosition).values({ communityId, feed, memberId: member.id, sequence: next, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: [chatReadPosition.communityId, chatReadPosition.feed, chatReadPosition.memberId],
          set: { sequence: next, updatedAt: new Date() },
        }).run();
      return { next, reader: next > (current?.sequence ?? 0) ? [member.id] : [] };
    }, { behavior: "immediate" });
    // Only the reader's own unread counts changed, such as on Home on another device.
    this.pages.notifyMembers(communityId, reader, "home");
    return { sequence: next };
  }

  private mutate(
    accountId: string,
    communityId: string,
    feed: ChatFeed,
    messageId: string,
    kind: keyof typeof mutationChanges,
    input: EditChatMessage | RemoveChatMessage | SetChatReaction | SetChatPin | SetChatPoll,
    apply: (tx: Transaction, member: Member, row: typeof chatMessage.$inferSelect) => typeof chatMessage.$inferSelect,
  ) {
    const requestFingerprint = fingerprint({ kind, ...input });
    const result = this.db.transaction((tx) => {
      const member = requireFeedMember(tx, accountId, communityId, feed);
      const floors = historyFloors(tx, communityId, member.id);
      if (kind === "pin" && member.role !== "owner") throw missingMessage();
      if (kind === "edit") this.requirePosting(member, feed);
      const receipt = tx.select().from(chatMutation).where(and(
        eq(chatMutation.communityId, communityId), eq(chatMutation.feed, feed),
        eq(chatMutation.memberId, member.id), eq(chatMutation.operationKey, input.operationKey),
      )).get();
      if (receipt) {
        if (receipt.messageId !== messageId || receipt.kind !== kind || receipt.fingerprint !== requestFingerprint) {
          throw new ConflictException({ code: "MUTATION_OPERATION_CONFLICT" });
        }
        const replay = tx.select().from(chatMessage).where(and(
          eq(chatMessage.communityId, communityId), eq(chatMessage.feed, feed), eq(chatMessage.id, messageId),
          kind === "poll" ? visible(floors) : undefined,
        )).get();
        if (!replay || (kind === "remove" && replay.authorId !== member.id && !canAdminister(member.role))) throw missingMessage();
        return { message: this.project(tx, member, floors, replay), changed: false };
      }
      const row = tx.select().from(chatMessage).where(and(
        eq(chatMessage.communityId, communityId), eq(chatMessage.feed, feed), eq(chatMessage.id, messageId), visible(floors), postsShown(member.community),
      )).get();
      // Notices are not messages: nothing can be edited, removed, reacted to, or pinned on one. A celebration is the exception
      // members can react to, and, as for any notice, nobody can change or pin it, its celebrated member included.
      if (!row || row.noticeKind || row.dailyTipDay !== null || row.dailyRoundupDay !== null || row.quickInviteId || (row.cardKind && kind !== "reaction")) throw missingMessage();
      if ((kind === "reaction" || kind === "pin" || kind === "poll") && row.removedAt) throw missingMessage();
      if (row.removedAt || ("expectedVersion" in input && row.version !== input.expectedVersion)) {
        throw new ConflictException({ code: "CHAT_VERSION_CONFLICT" });
      }
      const updated = apply(tx, member, row);
      // While totals are hidden, even a change event would expose that somebody voted.
      const changed = updated !== row && (kind !== "poll" || (updated.poll && pollShowsTotals(updated.poll)));
      if (changed) recordChatChange(tx, {
        communityId, feed, kind: mutationChanges[kind],
        messageId, messageVersion: updated.version,
      });
      tx.insert(chatMutation).values({
        communityId, feed, memberId: member.id, messageId, operationKey: input.operationKey, kind, fingerprint: requestFingerprint,
      }).run();
      return { message: this.project(tx, member, floors, updated), changed };
    }, { behavior: "immediate" });
    if (result.changed) this.wakeups.notify(communityId, feed);
    // Home counts unread messages and quotes announcements. It shows nothing of reactions, pins, or polls.
    if (result.changed && (kind === "remove" || (kind === "edit" && feed === "announcements"))) this.pages.notify(communityId, "home");
    return result.message;
  }

  private project(db: ReadDatabase, member: Member, floors: FeedFloors, row: typeof chatMessage.$inferSelect): ChatMessage {
    if (row.noticeKind || row.dailyTipDay !== null || row.dailyRoundup !== null) return this.projectNotice(db, member, row);
    if (row.cardKind) return this.projectCelebration(db, member, row);
    const quickInvite = row.quickInviteId && !row.removedAt
      ? chatShareable(this.shareables, "quick-invite")?.shared(db, { accountId: member.accountId, community: member.community }, row.quickInviteId)
        ?? { status: "unavailable" as const }
      : undefined;
    const meetupPhoto = row.meetupPhotoId && !row.removedAt ? this.sharedMeetupPhoto(db, member, row.meetupPhotoId) : undefined;
    const author = quickInvite?.status === "unavailable" || meetupPhoto?.available === false ? null : messageAuthor(db, row);
    const quoteRow = !row.removedAt && row.quoteMessageId ? db.select().from(chatMessage).where(and(
      eq(chatMessage.communityId, row.communityId), eq(chatMessage.feed, row.feed), eq(chatMessage.id, row.quoteMessageId), visible(floors),
      postsShown(member.community),
    )).get() : undefined;
    const quoteBody = !quoteRow || quoteRow.removedAt ? null
      : quoteRow.body === null ? this.attachmentQuote(db, member, quoteRow) : messageExcerpt(quoteRow.body, chatQuoteExcerptLength);
    const photo = this.livePhotoSize(db, row);
    const photoShown = photosShown(member.community, row.feed);
    const photoHidden = photo ? !photoShown : !row.removedAt && row.body === null && claimedPhoto(db, row.communityId, row.id) !== undefined;
    const attachment = !row.removedAt && row.feed === "community" ? db.select({ meetupId: chatMessageMeetup.meetupId })
      .from(chatMessageMeetup).where(and(eq(chatMessageMeetup.communityId, row.communityId), eq(chatMessageMeetup.feed, row.feed),
        eq(chatMessageMeetup.messageId, row.id))).get() : undefined;
    const threadAttachment = !row.removedAt && row.feed === "community" ? db.select({ threadId: chatMessageThread.threadId })
      .from(chatMessageThread).where(and(eq(chatMessageThread.communityId, row.communityId), eq(chatMessageThread.feed, row.feed),
        eq(chatMessageThread.messageId, row.id))).get() : undefined;
    const reactions = row.removedAt ? [] : this.reactionsOf(db, member, row);
    const isOwn = row.authorId === member.id;
    const poll = !row.removedAt && row.poll ? this.projectPoll(db, member, row, row.poll) : undefined;
    return {
      id: row.id,
      feed: row.feed,
      sequence: row.sequence,
      version: row.version,
      body: row.body,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      author,
      isOwn,
      edited: row.version > 1 && !row.removedAt && !quickInvite && !meetupPhoto,
      removed: row.removedAt !== null,
      quote: row.removedAt ? null : row.quoteMessageId ? {
        messageId: row.quoteMessageId,
        version: quoteRow?.version ?? 1,
        body: quoteBody,
        edited: (quoteRow?.version ?? 1) > 1 && !quoteRow?.removedAt && !quoteRow?.meetupPhotoId,
        unavailable: quoteBody === null || (quoteRow?.body === null && quoteBody === chatPhotoUnavailable),
      } : null,
      ...(quickInvite ? { quickInvite } : {}),
      ...(meetupPhoto ? { meetupPhoto } : {}),
      meetup: attachment ? this.sharedMeetup(db, member, attachment.meetupId) : null,
      thread: threadAttachment ? this.sharedThread(db, member, threadAttachment.threadId) : null,
      photo: photoShown ? photo : null,
      ...(poll ? { poll } : {}),
      ...(photoHidden ? { photoHidden: true as const } : {}),
      reactionRevision: row.reactionRevision,
      pinned: row.pinnedAt !== null,
      pinRevision: row.pinRevision,
      reactions,
      ...(row.removedAt ? noMentions : readChatMentions(db, row, member.id, isOwn)),
      notice: null,
    };
  }

  private projectPoll(db: ReadDatabase, member: Member, row: MessageRow, poll: NonNullable<MessageRow["poll"]>) {
    const tally = db.select({
      optionIndex: chatPollVote.optionIndex, count: count(),
      viewerRevision: sql<number>`max(case when ${chatPollVote.memberId} = ${member.id} then ${chatPollVote.revision} else 0 end)`,
    }).from(chatPollVote).where(and(pollVotes(row), pollShowsTotals(poll) ? undefined : eq(chatPollVote.memberId, member.id)))
      .groupBy(chatPollVote.optionIndex).all();
    return projectChatPoll(poll, row.pollRevision, row.authorId === member.id || canAdminister(member.role), tally);
  }

  // A shared topic as this viewer reads it now, or the plain "no longer available" form when it is gone, its feature is off, or nothing implements it.
  private sharedMeetupPhoto(db: ReadDatabase, member: Member, id: string) {
    return chatShareable(this.shareables, "meetup-photo")?.shared(db, { accountId: member.accountId, community: member.community }, id) ?? { available: false as const };
  }

  private sharedThread(db: ReadDatabase, member: Member, threadId: string): SharedThread {
    const found = chatShareable(this.shareables, "thread")?.shared(db, { accountId: member.accountId, community: member.community }, threadId) ?? null;
    return found ? { available: true, ...found } : { available: false };
  }

  // A shared Meetup as this viewer reads it now, or the plain "no longer available" form when it is gone, Meetups is off, or nothing implements it.
  private sharedMeetup(db: ReadDatabase, member: Member, meetupId: string): ChatMeetupCard {
    const found = chatShareable(this.shareables, "meetup")?.shared(db, { accountId: member.accountId, community: member.community }, meetupId) ?? null;
    return found ? { available: true, ...found } : { available: false };
  }

  private reactionsOf(db: ReadDatabase, member: Member, row: typeof chatMessage.$inferSelect) {
    return db.select({
      emoji: chatReaction.emoji, count: count(),
      isOwn: sql`max(case when ${chatReaction.memberId} = ${member.id} then 1 else 0 end)`.mapWith(Boolean),
    }).from(chatReaction).where(and(eq(chatReaction.communityId, row.communityId), eq(chatReaction.feed, row.feed),
      eq(chatReaction.messageId, row.id))).groupBy(chatReaction.emoji).all();
  }

  // What a celebration shows: the celebrated member's current name, the milestone, and the field's current name. The date is
  // never read here. Like a notice it has no body, quote, mentions, or pin; unlike one, it carries reactions.
  private celebrationOf(db: ReadDatabase, row: typeof chatMessage.$inferSelect) {
    const celebrated = db.select({ unit: chatCelebration.unit, count: chatCelebration.count, fieldName: profileDateField.name })
      .from(chatCelebration)
      .innerJoin(profileDateField, and(eq(profileDateField.communityId, chatCelebration.communityId), eq(profileDateField.id, chatCelebration.fieldId)))
      .where(and(eq(chatCelebration.communityId, row.communityId), eq(chatCelebration.feed, "community"), eq(chatCelebration.messageId, row.id))).get();
    if (!celebrated) throw new Error("A celebration card has no celebration record.");
    const author = messageAuthor(db, row);
    return { author, notice: { kind: "celebration" as const, milestone: { unit: celebrated.unit, count: celebrated.count }, fieldName: celebrated.fieldName } };
  }

  private projectCelebration(db: ReadDatabase, member: Member, row: typeof chatMessage.$inferSelect): ChatMessage {
    const { author, notice } = this.celebrationOf(db, row);
    return {
      id: row.id,
      feed: row.feed,
      sequence: row.sequence,
      version: row.version,
      body: null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      author,
      isOwn: false,
      edited: false,
      removed: false,
      quote: null,
      meetup: null,
      thread: null,
      photo: null,
      reactionRevision: row.reactionRevision,
      pinned: false,
      pinRevision: 0,
      reactions: this.reactionsOf(db, member, row),
      ...noMentions,
      notice,
    };
  }

  // A notice is served without body, quote, reactions, or pin. Unshared attendance has no author, so the member is
  // not named in pages or in the change feed; the notice is the same for every reader, including the member.
  private projectNotice(db: ReadDatabase, member: Member, row: typeof chatMessage.$inferSelect): ChatMessage {
    const dailyTip = row.dailyTipDay === null ? null : { kind: "daily-tip" as const, text: row.body ?? "" };
    const attendance = row.noticeKind === "meetup-attendance" && row.noticeMeetupId ? {
      kind: "meetup-attendance" as const,
      meetup: {
        id: row.noticeMeetupId,
        title: db.select({ title: meetup.title }).from(meetup).where(and(eq(meetup.communityId, row.communityId), eq(meetup.id, row.noticeMeetupId))).get()?.title ?? "",
      },
      // The notice stores the member's own choice; with Attendee Names off it names nobody, and names them again when the switch returns.
      attendanceShared: row.noticeShared === true && featureEnabled(member.community, "attendee-names"),
    } : null;
    const roundup = row.dailyRoundup && visibleRoundup(db, this.visibility, row.communityId, member.id, row.dailyRoundup);
    const named = !dailyTip && !roundup && (attendance === null || attendance.attendanceShared);
    return {
      id: row.id,
      feed: row.feed,
      sequence: row.sequence,
      version: row.version,
      body: null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      author: named ? messageAuthor(db, row) : null,
      isOwn: false,
      edited: false,
      removed: row.removedAt !== null,
      quote: null,
      meetup: null,
      thread: null,
      photo: null,
      reactionRevision: 0,
      pinned: false,
      pinRevision: 0,
      reactions: [],
      ...noMentions,
      notice: dailyTip ?? roundup ?? attendance ?? { kind: "member-joined" },
    };
  }

  // The size of a message's live photo, whatever its switch says.
  private livePhotoSize(db: ReadDatabase, row: typeof chatMessage.$inferSelect) {
    const photo = row.removedAt ? undefined : livePhoto(db, row.communityId, row.id);
    return photo ? { width: photo.width, height: photo.height } : null;
  }

  // What a quote of a message without text reads, or null when nothing of it can be shown: a photo alone that its switch hides.
  private attachmentQuote(db: ReadDatabase, member: Member, row: typeof chatMessage.$inferSelect) {
    if (row.quickInviteId) return "Quick invite";
    if (row.meetupPhotoId) return this.sharedMeetupPhoto(db, member, row.meetupPhotoId).available ? "Shared a Meetup photo" : null;
    if (row.cardKind) {
      const { author, notice } = this.celebrationOf(db, row);
      return "Celebrating " + (author?.displayName ?? "Former member") + ": " + celebrationMilestoneLabel(notice.milestone);
    }
    const photo = this.livePhotoSize(db, row);
    if (photo && photosShown(member.community, row.feed)) return chatPhotoQuote;
    if (!photo && claimedPhoto(db, row.communityId, row.id)) return chatPhotoUnavailable;
    if (row.feed !== "community") return null;
    const inMessage = and(eq(chatMessageThread.communityId, row.communityId), eq(chatMessageThread.feed, row.feed), eq(chatMessageThread.messageId, row.id));
    if (db.select({ threadId: chatMessageThread.threadId }).from(chatMessageThread).where(inMessage).get()) return chatThreadQuote;
    const meetupShared = db.select({ meetupId: chatMessageMeetup.meetupId }).from(chatMessageMeetup).where(and(
      eq(chatMessageMeetup.communityId, row.communityId), eq(chatMessageMeetup.feed, row.feed), eq(chatMessageMeetup.messageId, row.id),
    )).get();
    return meetupShared ? chatMeetupQuote : null;
  }

  // Everyone posts in Community Chat. The owner can delegate posting in Announcements.
  canPost(member: Member, feed: ChatFeed) {
    return feed !== "announcements" || hasAdminPermission({ role: member.role, adminPermissions: storedAdminPermissions(member.community) }, "announcements");
  }

  requirePosting(member: Member, feed: ChatFeed) {
    if (!this.canPost(member, feed)) throw new NotFoundException({ code: "COMMUNITY_NOT_FOUND" });
  }

  // Photos in Community Chat off tells an active member so; Announcements have no photo switch.
  requirePhotos(member: Member, feed: ChatFeed) {
    if (feed === "community") requirePhotos(member.community, "chat-photos");
  }
}
