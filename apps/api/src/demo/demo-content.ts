import { createHash, randomUUID } from "node:crypto";
import { eq, and } from "drizzle-orm";
import { chatEmojis } from "../../../../libs/contracts/src/chat.js";
import type { ChatEmoji, ChatFeed } from "../../../../libs/contracts/src/chat.js";
import { meetupNoticeChangeSchema, meetupTimeOptions } from "../../../../libs/contracts/src/meetup.js";
import type { MeetupDeclineReason, MeetupNoticeChange } from "../../../../libs/contracts/src/meetup.js";
import { allowsCommunityMembers, allowsSelectedMembers, isProfileDateValue } from "#profile-dates/contracts";
import type { ProfileDateFormat, ProfileDateSharing } from "#profile-dates/contracts";
import { recordChatChange } from "#chat/api";
import type { AppDatabase } from "../db/database.js";
import * as schema from "../db/schema.js";

export type Transaction = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];

// Demo examples are plain rows written beside the services that normally own them. Each helper below mirrors the
// state those services leave behind (versions, revisions, change cursors, notices) so the examples behave like
// data that members created through the app.

const hour = 3_600_000;
const day = 24 * hour;
/** The zone the demo Meetups are planned in, and so the zone of every demo community. */
export const demoTimeZone = "America/New_York";
const planningZone = demoTimeZone;

type Mode = "in-person" | "online" | "hybrid";
/** Member display name, answer, and the chosen way to join a hybrid meetup. A No may carry a reason instead. */
type RsvpSeed =
  | [member: string, answer: "yes" | "maybe", participation?: "in-person" | "online"]
  | [member: string, answer: "no", declineReason?: MeetupDeclineReason];
/** Member display name, hours after the thread opened, and the reply. */
type ReplySeed = [member: string, hoursLater: number, body: string];
type WhenSeed = { inDays: number; at: string };

/** `outcome` is the position of the reply the topic's author marked as the outcome. */
export type ThreadSeed = { key: string; author: string; daysAgo: number; title: string; body: string; replies: ReplySeed[]; outcome?: number };

type MeetupBase = WhenSeed & {
  key: string; title: string; description: string; organizer: string; durationMinutes: number;
  mode: Mode; location: string; meetingUrl: string; rsvps: RsvpSeed[];
};
export type MeetupSeed = MeetupBase & (
  | { state: "proposed" | "confirmed" | "cancelled" }
  // Confirmed after the organizer moved it. Earlier replies belong to the old time and were notified of the change.
  | { state: "rescheduled"; before: WhenSeed; laterRsvps: RsvpSeed[] }
);

/** Display name and the options (by position) that member chose. */
export type BallotSeed = {
  title: string; description: string; organizer: string; durationMinutes: number; mode: Mode;
  options: WhenSeed[]; responses: Array<[member: string, options: number[]]>;
};

type ReactionSeed = Partial<Record<ChatEmoji, string[]>>;
/** An activity notice about `author`, in Community Chat only. It has no body and takes a feed position like a message. */
type NoticeSeed = { kind: "member-joined" } | { kind: "meetup-attendance"; meetup: string; shared: boolean };
export type ChatSeed = {
  key?: string; author: string; hoursAgo: number; body: string; quote?: string; meetup?: string; thread?: string;
  reactions?: ReactionSeed; pinned?: boolean; notice?: NoticeSeed;
};
/** Messages are listed oldest first. A member missing from readBehind has read everything. */
export type FeedSeed = { messages: ChatSeed[]; readBehind: Record<string, number> };

/** Member display name, date field name, value, and who can see it. */
export type DateSeed = [member: string, field: string, value: string, audience: "community" | "only-me" | string[]];
export type SeededDateField = { id: string; format: ProfileDateFormat; sharing: ProfileDateSharing };

export type CommunityContent = {
  /** Members who turned "Show my name on Meetups I'm attending" off. Everyone else shows it, by default. */
  attendanceHidden: string[]; threads: ThreadSeed[]; meetups: MeetupSeed[]; ballots: BallotSeed[]; chat: FeedSeed; announcements: FeedSeed; dates: DateSeed[];
};

function fingerprint(value: object) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function startAt(now: Date, { inDays, at }: WhenSeed) {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: planningZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date(now.getTime() + inDays * day));
  const option = meetupTimeOptions(date + "T" + at, planningZone)[0];
  if (!option) throw new Error("Invalid demo time " + date + " " + at);
  return new Date(option.startAt);
}

export function seedContent(
  tx: Transaction, now: Date, communityId: string, members: ReadonlyMap<string, string>,
  fields: ReadonlyMap<string, SeededDateField>, content: CommunityContent,
) {
  function member(name: string) {
    const id = members.get(name);
    if (!id) throw new Error("Unknown demo member " + name);
    return id;
  }
  const ago = (hours: number) => new Date(now.getTime() - hours * hour);

  for (const name of content.attendanceHidden) {
    tx.insert(schema.meetupAttendanceSharing).values({ communityId, memberId: member(name), shown: false }).run();
  }

  const threads = new Map<string, { id: string; createdAt: Date }>();
  for (const seed of content.threads) {
    const id = randomUUID();
    const createdAt = ago(seed.daysAgo * 24);
    threads.set(seed.key, { id, createdAt });
    tx.insert(schema.thread).values({ id, communityId, authorId: member(seed.author), title: seed.title, body: seed.body, createdAt }).run();
    const replyIds: string[] = [];
    for (const [author, hoursLater, body] of seed.replies) {
      const replyId = randomUUID();
      replyIds.push(replyId);
      tx.insert(schema.reply).values({
        id: replyId, communityId, threadId: id, authorId: member(author), body,
        createdAt: new Date(Math.min(now.getTime(), createdAt.getTime() + hoursLater * hour)),
      }).run();
    }
    // Only the topic's author sets an outcome, and it must be one of the topic's replies.
    if (seed.outcome !== undefined) {
      const replyId = replyIds[seed.outcome];
      if (!replyId) throw new Error("Unknown outcome reply for " + seed.key);
      tx.insert(schema.threadOutcome).values({ communityId, threadId: id, replyId }).run();
    }
  }

  const meetups = new Map<string, string>();
  for (const seed of content.meetups) {
    const id = randomUUID();
    meetups.set(seed.key, id);
    const start = startAt(now, seed);
    const createdAt = new Date(Math.min(start.getTime() - 7 * day, now.getTime() - 5 * day));
    const organizerId = member(seed.organizer);
    // The service creates a Proposed meetup at version 1. Confirming, cancelling, and rescheduling each add one version.
    const lifecycle = {
      proposed: { status: "proposed", version: 1, proposalRevision: 1, updatedAt: createdAt },
      confirmed: { status: "confirmed", version: 2, proposalRevision: 1, updatedAt: new Date(Math.min(now.getTime(), createdAt.getTime() + day)) },
      cancelled: { status: "cancelled", version: 3, proposalRevision: 1, updatedAt: ago(24) },
      rescheduled: { status: "confirmed", version: 3, proposalRevision: 2, updatedAt: ago(47) },
    } as const;
    const { status, version, proposalRevision, updatedAt } = lifecycle[seed.state];
    tx.insert(schema.meetup).values({
      id, communityId, organizerId, createOperationKey: randomUUID(), createFingerprint: fingerprint({ key: seed.key, title: seed.title }),
      title: seed.title, description: seed.description, startAt: start, planningZone, durationMinutes: seed.durationMinutes,
      mode: seed.mode, location: seed.location, meetingUrl: seed.meetingUrl, status, version, proposalRevision, createdAt, updatedAt,
    }).run();

    function recordRsvps(rsvps: RsvpSeed[], revision: number) {
      for (const rsvp of rsvps) {
        const [name, answer] = rsvp;
        const chosen = rsvp[1] === "no" ? undefined : rsvp[2];
        const declineReason = rsvp[1] === "no" ? rsvp[2] ?? null : null;
        const memberId = member(name);
        if (memberId === organizerId) throw new Error("The organizer does not reply to their own meetup: " + name);
        const attending = answer !== "no";
        const participationMode = !attending ? null : seed.mode === "hybrid" ? chosen ?? "in-person" : seed.mode;
        tx.insert(schema.meetupRsvp).values({
          communityId, meetupId: id, memberId, proposalRevision: revision, answer, participationMode,
          declineReason, version: 1,
        }).run();
      }
    }
    function notify(change: MeetupNoticeChange, recipients: RsvpSeed[], noticeVersion: number, changedAt: Date) {
      // Only members who said Yes or Maybe to the earlier plan are told about a change.
      for (const [name, answer] of recipients) {
        if (answer === "no") continue;
        tx.insert(schema.meetupChangeNotice).values({
          communityId, meetupId: id, memberId: member(name), version: noticeVersion,
          change: meetupNoticeChangeSchema.parse(change), changedAt, dismissedAt: null,
        }).run();
      }
    }
    recordRsvps(seed.rsvps, 1);
    if (seed.state === "rescheduled") {
      recordRsvps(seed.laterRsvps, 2);
      notify({ kind: "updated", fields: ["start"], previousTime: { startAt: startAt(now, seed.before).toISOString(), planningZone } },
        seed.rsvps, 2, ago(48));
    } else if (seed.state === "cancelled") {
      notify({ kind: "cancelled" }, seed.rsvps, 3, updatedAt);
    }
  }

  for (const seed of content.ballots) {
    const id = randomUUID();
    const createdAt = ago(72);
    tx.insert(schema.meetupBallot).values({
      id, communityId, organizerId: member(seed.organizer), createOperationKey: randomUUID(),
      createFingerprint: fingerprint({ title: seed.title }), title: seed.title, description: seed.description, planningZone,
      durationMinutes: seed.durationMinutes, mode: seed.mode, createdAt, updatedAt: createdAt,
    }).run();
    const optionIds = seed.options.map((option) => {
      const optionId = randomUUID();
      tx.insert(schema.meetupBallotOption).values({ id: optionId, communityId, ballotId: id, startAt: startAt(now, option) }).run();
      return optionId;
    });
    for (const [name, chosen] of seed.responses) {
      const memberId = member(name);
      tx.insert(schema.meetupBallotResponse).values({ communityId, ballotId: id, memberId, version: 1 }).run();
      for (const position of chosen) {
        const optionId = optionIds[position];
        if (!optionId) throw new Error("Unknown ballot option " + position);
        tx.insert(schema.meetupBallotSelection).values({ communityId, ballotId: id, memberId, optionId }).run();
      }
    }
  }

  function seedFeed(feed: ChatFeed, { messages, readBehind }: FeedSeed) {
    if (!messages.length) return;
    // The feed head must exist before any change is recorded; message sequences are assigned in listed order.
    tx.insert(schema.chatFeedHead).values({ communityId, feed }).run();
    const stored = new Map<string, { id: string; createdAt: Date }>();
    messages.forEach((seed, index) => {
      const id = randomUUID();
      const createdAt = ago(seed.hoursAgo);
      const quoted = seed.quote ? stored.get(seed.quote) : undefined;
      if (seed.quote && !quoted) throw new Error("A quote must follow its message: " + seed.quote);
      if (seed.notice && (feed !== "community" || seed.body || seed.quote || seed.meetup || seed.thread || seed.reactions || seed.pinned)) {
        throw new Error("A notice is a bare Community Chat entry: " + seed.author);
      }
      const noticeMeetup = seed.notice?.kind === "meetup-attendance" ? meetups.get(seed.notice.meetup) : undefined;
      if (seed.notice?.kind === "meetup-attendance" && !noticeMeetup) throw new Error("Unknown notice meetup " + seed.notice.meetup);
      tx.insert(schema.chatMessage).values({
        id, communityId, feed, authorId: member(seed.author), createOperationKey: randomUUID(),
        createFingerprint: fingerprint({ body: seed.body, quote: seed.quote, meetup: seed.meetup, thread: seed.thread, notice: seed.notice }),
        sequence: index + 1, body: seed.body || null, ...(quoted ? { quoteMessageId: quoted.id } : {}), createdAt, updatedAt: createdAt,
        ...(seed.notice ? {
          noticeKind: seed.notice.kind, noticeMeetupId: noticeMeetup ?? null,
          noticeShared: seed.notice.kind === "meetup-attendance" ? seed.notice.shared : null,
        } : {}),
      }).run();
      if (seed.key) stored.set(seed.key, { id, createdAt });
      const meetupId = seed.meetup ? meetups.get(seed.meetup) : undefined;
      if (seed.meetup && !meetupId) throw new Error("Unknown shared meetup " + seed.meetup);
      if (meetupId) tx.insert(schema.chatMessageMeetup).values({ communityId, feed: "community", messageId: id, meetupId }).run();
      const shared = seed.thread ? threads.get(seed.thread) : undefined;
      if (seed.thread && !shared) throw new Error("Unknown shared discussion " + seed.thread);
      if (shared) tx.insert(schema.chatMessageThread).values({ communityId, feed: "community", messageId: id, threadId: shared.id }).run();
      recordChatChange(tx, { communityId, feed, kind: "created", messageId: id, messageVersion: 1 });
      // Reactions and pins arrive after the message, one change each, like the live mutations.
      const where = and(eq(schema.chatMessage.communityId, communityId), eq(schema.chatMessage.feed, feed), eq(schema.chatMessage.id, id));
      let reactionRevision = 0;
      for (const emoji of chatEmojis) {
        for (const name of seed.reactions?.[emoji] ?? []) {
          tx.insert(schema.chatReaction).values({ communityId, feed, messageId: id, memberId: member(name), emoji }).run();
          reactionRevision += 1;
          recordChatChange(tx, { communityId, feed, kind: "reaction-updated", messageId: id, messageVersion: 1 });
        }
      }
      if (reactionRevision) tx.update(schema.chatMessage).set({ reactionRevision }).where(where).run();
      if (seed.pinned) {
        tx.update(schema.chatMessage).set({ pinnedAt: new Date(Math.min(now.getTime(), createdAt.getTime() + hour)), pinRevision: 1 }).where(where).run();
        recordChatChange(tx, { communityId, feed, kind: "pin-updated", messageId: id, messageVersion: 1 });
      }
    });
    tx.update(schema.chatFeedHead).set({ messageHead: messages.length })
      .where(and(eq(schema.chatFeedHead.communityId, communityId), eq(schema.chatFeedHead.feed, feed))).run();
    for (const name of Object.keys(readBehind)) member(name);
    for (const [name, memberId] of members) {
      tx.insert(schema.chatReadPosition).values({
        communityId, feed, memberId, sequence: Math.max(0, messages.length - (readBehind[name] ?? 0)), updatedAt: now,
      }).run();
    }
  }
  seedFeed("community", content.chat);
  seedFeed("announcements", content.announcements);

  // A shared date is visible to the community, a private one to nobody, and one with recipients only to those members.
  for (const [name, fieldName, value, audience] of content.dates) {
    const field = fields.get(fieldName);
    if (!field) throw new Error("Unknown demo date " + fieldName);
    if (!isProfileDateValue(field.format, value)) throw new Error("Invalid demo date " + value);
    if (audience === "community" && !allowsCommunityMembers(field.sharing)) throw new Error(fieldName + " cannot be shared with the community");
    if (Array.isArray(audience) && !allowsSelectedMembers(field.sharing)) throw new Error(fieldName + " cannot be shared with selected members");
    const membershipId = member(name);
    tx.insert(schema.profileDateEntry).values({
      communityId, membershipId, fieldId: field.id, value, shared: audience === "community", version: 1,
    }).run();
    if (Array.isArray(audience)) {
      for (const recipient of audience) {
        tx.insert(schema.profileDateGrant).values({ communityId, membershipId, fieldId: field.id, recipientId: member(recipient) }).run();
      }
    }
  }
}
