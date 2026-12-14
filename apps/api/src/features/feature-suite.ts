import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { and, eq, isNull, sql } from "drizzle-orm";
import sharp from "sharp";
import { chatPageSchema, chatPhotosOffCode } from "#contracts/chat";
import type { FeatureId } from "#contracts/features";
import { chatFeedHead, chatMessage, chatPhoto } from "#chat/api";
import { directConversation, directMessage } from "#direct-messages/api";
import { reply, thread } from "#discussions/api";
import { meetup, meetupBallot, meetupBallotOption, meetupRsvp } from "#meetups/api";
import { generatedInvitationSchema } from "#invitations/contracts";
import { membership } from "#platform/api/schema";
import { profileCelebrationSettings, profileDateField, profileDateSettings } from "../db/schema.js";
import { createPerson, directoryBadges, mondayAfternoon, optInToCall, profileBadges } from "../testing/community-world.js";
import type { Person } from "../testing/community-world.js";
import type { TestApp } from "../testing/test-app.js";

/** A member of the community a suite case runs in. */
export interface SuiteMember extends Person { membershipId: string }

export interface SuiteWorld { app: TestApp; communityId: string }

/** What an endpoint's path and body are built from: the community, the member who calls it, and the ids its `records` made. */
export interface EndpointWorld { communityId: string; memberId: string; records: Readonly<Record<string, string>> }

/**
 * One feature's part in the shared suite (decision 25). A feature joins the suite by adding one entry to {@link featureSuite}: its endpoints, and,
 * when it adds something about a member to a shared screen, how to set that up and how to read it back. feature-suite.spec.ts runs every case
 * for every entry on the whole app, and fails if a feature id has no entry.
 */
export interface FeatureSuiteEntry {
  id: FeatureId;
  /** The feature's own endpoints. Each answers 404 COMMUNITY_NOT_FOUND (or its `offCode`) when the feature is off and `status` (200 by default) when it is on. */
  endpoints: readonly {
    method: "GET" | "PUT" | "POST" | "PATCH" | "DELETE";
    /** The whole path, `memberId` being the membership of the member who calls it. */
    path: (world: EndpointWorld) => string;
    /** A valid body, so a refusal can only be the feature being off. */
    json?: object;
    /** The same, for a body that names a row the entry's `records` made. */
    jsonFrom?: (world: EndpointWorld) => object;
    /** A raw upload instead of JSON, sent with this content type. */
    upload?: { contentType: string; bytes: () => Promise<Uint8Array<ArrayBuffer>> };
    status?: number;
    /** The code of the 404 when off, for an endpoint whose route hides every refusal behind its own answer, as the photo routes do. */
    offCode?: string;
    /**
     * The code of the 404 when the feature itself is off or locked, for an endpoint that tells an active member so, as a photo
     * upload does. While a feature above it or one it requires is off, `offCode` applies: the member is not told which switch it is.
     */
    ownOffCode?: string;
  }[];
  /** For endpoints that need rows to exist: makes them by direct database setup, so it runs whether the feature is on or off. `author` is the member who calls the endpoints. */
  records?: (world: SuiteWorld, author: SuiteMember) => Promise<Record<string, string>>;
  /**
   * For a feature that does its work in the background, such as an automatic post: makes it happen once and says whether the
   * feature did it. Runs whether the feature is on or off; `owner` is the community's owner.
   */
  effect?: (world: SuiteWorld, owner: SuiteMember) => Promise<boolean>;
  /** For a feature that adds something about a member to a shared screen. */
  contribution?: {
    /** The moment at which a member who contributes shows it, for a contribution that depends on the time. The suite fakes the clock to it. */
    at?: Date;
    /** Makes `subject` contribute in this community. Direct database setup is fine, and runs whether the feature is on or off. */
    setUp: (world: SuiteWorld, subject: SuiteMember) => void | Promise<void>;
    /** For each shared screen the contribution can appear on, whether `viewer` is shown it about `subject` in this community. */
    seenOn: (world: SuiteWorld, viewer: SuiteMember, subject: SuiteMember) => Promise<boolean[]>;
  };
}

const photoNotFound = "CHAT_PHOTO_NOT_FOUND";
const threads = ({ communityId }: EndpointWorld) => "/api/communities/" + communityId + "/threads";

/** Stores a small photo file and its row, attached to the message, as an upload that a message claimed would be. */
async function storedPhoto({ app, communityId }: SuiteWorld, uploaderId: string, place: "community" | "announcements" | "direct" | "discussion", messageId: string) {
  const webp = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 30, g: 120, b: 200 } } }).webp().toBuffer();
  const storageKey = randomUUID();
  mkdirSync(join(app.directory, "chat-photos", communityId), { recursive: true });
  writeFileSync(join(app.directory, "chat-photos", communityId, storageKey + ".webp"), webp);
  app.db.insert(chatPhoto).values({
    id: randomUUID(), communityId, uploaderId, operationKey: randomUUID(), fingerprint: randomUUID(), storageKey, width: 8, height: 8,
    place, messageId, createdAt: new Date(),
  }).run();
}

/** A topic and a reply, each with a stored photo, written directly so they exist whatever the switches say. */
async function discussionRecords(world: SuiteWorld, author: SuiteMember) {
  const { app, communityId } = world;
  const now = new Date();
  const threadId = randomUUID();
  const replyId = randomUUID();
  app.db.insert(thread).values({ id: threadId, communityId, authorId: author.membershipId, title: "Suite topic", body: "Body", createdAt: now }).run();
  app.db.insert(reply).values({ id: replyId, communityId, threadId, authorId: author.membershipId, body: "Suite reply", createdAt: now }).run();
  await storedPhoto(world, author.membershipId, "discussion", threadId);
  await storedPhoto(world, author.membershipId, "discussion", replyId);
  return { threadId, replyId };
}

function ownerOf({ app, communityId }: SuiteWorld) {
  const owner = app.db.select({ id: membership.id }).from(membership).where(and(eq(membership.communityId, communityId), eq(membership.role, "owner"))).get();
  if (!owner) throw new Error("The community has no owner.");
  return owner.id;
}

/** A Chat message in the feed, written directly at the feed's next sequence. */
function feedMessage({ app, communityId }: SuiteWorld, authorId: string, body: string, feed: "community" | "announcements" = "community") {
  return app.db.transaction((tx) => {
    tx.insert(chatFeedHead).values({ communityId, feed }).onConflictDoNothing().run();
    const head = tx.update(chatFeedHead).set({ messageHead: sql`${chatFeedHead.messageHead} + 1` })
      .where(and(eq(chatFeedHead.communityId, communityId), eq(chatFeedHead.feed, feed))).returning({ sequence: chatFeedHead.messageHead }).get();
    if (!head) throw new Error("Missing chat feed head");
    const id = randomUUID();
    const now = new Date();
    tx.insert(chatMessage).values({
      id, communityId, feed, authorId, createOperationKey: randomUUID(), createFingerprint: "suite", sequence: head.sequence, body, createdAt: now, updatedAt: now,
    }).run();
    return id;
  });
}

/**
 * For Chat, Announcements, and Photos in Community Chat: a Community Chat message from the owner with a photo, one from the
 * member, and an announcement from the owner with a photo. Written directly, so they exist whatever the switches say.
 */
async function feedRecords(world: SuiteWorld, author: SuiteMember) {
  const ownerId = ownerOf(world);
  const theirs = feedMessage(world, ownerId, "Suite message from the owner");
  const own = feedMessage(world, author.membershipId, "Suite message");
  const announcement = feedMessage(world, ownerId, "Suite announcement", "announcements");
  await storedPhoto(world, ownerId, "community", theirs);
  await storedPhoto(world, ownerId, "announcements", announcement);
  return { theirs, own, announcement };
}

/**
 * For Direct Messages and its photos: the conversation between the owner and the member, holding a message with a photo from
 * the owner. A community has one conversation per pair, so a second entry reuses it.
 */
async function directRecords(world: SuiteWorld, author: SuiteMember) {
  const { app, communityId } = world;
  const ownerId = ownerOf(world);
  const [lowMemberId = ownerId, highMemberId = author.membershipId] = [ownerId, author.membershipId].sort();
  const existing = app.db.select({ id: directConversation.id }).from(directConversation).where(and(
    eq(directConversation.communityId, communityId), eq(directConversation.lowMemberId, lowMemberId), eq(directConversation.highMemberId, highMemberId),
  )).get();
  const first = existing && app.db.select({ id: directMessage.id }).from(directMessage)
    .where(and(eq(directMessage.conversationId, existing.id), eq(directMessage.sequence, 1))).get();
  if (existing && first) return { ownerId, conversationId: existing.id, directId: first.id };
  const now = new Date();
  const conversationId = randomUUID();
  app.db.insert(directConversation).values({
    id: conversationId, communityId, lowMemberId, highMemberId, createdById: ownerId,
    createOperationKey: randomUUID(), createFingerprint: "suite", messageHead: 1, createdAt: now, lastActivityAt: now,
  }).run();
  const directId = randomUUID();
  app.db.insert(directMessage).values({
    id: directId, communityId, conversationId, authorId: ownerId, createOperationKey: randomUUID(), createFingerprint: "suite", sequence: 1,
    body: "Suite direct message", createdAt: now, updatedAt: now,
  }).run();
  await storedPhoto(world, ownerId, "direct", directId);
  return { ownerId, conversationId, directId };
}

/** For Celebrations: a full-date field that the community celebrates, written directly so it exists whatever the switches say. */
function celebrationRecords({ app, communityId }: SuiteWorld) {
  const fieldId = randomUUID();
  app.db.insert(profileDateSettings).values({ communityId, revision: 1 }).onConflictDoNothing().run();
  app.db.insert(profileDateField).values({ id: fieldId, communityId, name: "Suite date", helpText: "", format: "full-date", archived: false, position: 99 }).run();
  app.db.insert(profileCelebrationSettings).values({ communityId, fieldId }).run();
  return Promise.resolve({ fieldId });
}

let joiners = 0;
/** A new account joins through an invitation from the owner; true when Community Chat gained a join notice for it. */
async function joinNoticePosted({ app, communityId }: SuiteWorld, owner: SuiteMember) {
  joiners += 1;
  const email = "suite-joiner-" + joiners + "@example.test";
  const joiner = await createPerson(app, email);
  const generated = await app.request("/api/communities/" + communityId + "/invitations/generate", { cookie: owner.cookie, json: { email } });
  if (generated.status !== 201) throw new Error("The invitation was not made: " + generated.status);
  const token = new URL(generatedInvitationSchema.parse(await generated.json()).url).pathname.split("/").at(-1) ?? "";
  const accepted = await app.request("/api/invitations/" + token + "/accept", {
    cookie: joiner.cookie, json: { displayName: "Joiner " + joiners, guidelinesAccepted: true, guidelines: "Be kind" },
  });
  if (accepted.status !== 201) throw new Error("The invitation was not accepted: " + accepted.status);
  const joined = app.db.select({ id: membership.id }).from(membership)
    .where(and(eq(membership.communityId, communityId), eq(membership.accountId, joiner.accountId))).get();
  if (!joined) throw new Error("The joiner has no membership.");
  return app.db.select({ id: chatMessage.id }).from(chatMessage)
    .where(and(eq(chatMessage.communityId, communityId), eq(chatMessage.authorId, joined.id), eq(chatMessage.noticeKind, "member-joined"))).all().length > 0;
}

/** A Yes from the owner to a new Meetup, already past its delay, is published; true when its attendance notice was posted. */
function attendanceNoticePosted(world: SuiteWorld, owner: SuiteMember) {
  const { app, communityId } = world;
  const { id: meetupId } = organizedMeetup(world, new Date("2040-01-15T15:00:00Z"), "confirmed");
  app.db.insert(meetupRsvp).values({
    communityId, meetupId, memberId: owner.membershipId, proposalRevision: 1, answer: "yes", participationMode: "in-person", version: 1,
    chatNoticeDueAt: new Date(Date.now() - 1_000),
  }).run();
  app.publishDueAttendance(new Date());
  const posted = app.db.select({ id: chatMessage.id }).from(chatMessage).where(and(
    eq(chatMessage.communityId, communityId), eq(chatMessage.noticeKind, "meetup-attendance"), eq(chatMessage.noticeMeetupId, meetupId), isNull(chatMessage.removedAt),
  )).all();
  return Promise.resolve(posted.length > 0);
}

const community = ({ communityId }: Pick<EndpointWorld, "communityId">) => "/api/communities/" + communityId;
const feedPath = (world: Pick<EndpointWorld, "communityId">) => community(world) + "/chat/community";
const directPath = (world: EndpointWorld) => community(world) + "/direct-messages";
const conversationPath = (world: EndpointWorld) => directPath(world) + "/" + world.records["conversationId"];
const announcementsPath = (world: EndpointWorld) => community(world) + "/chat/announcements";
const jpeg = { contentType: "image/jpeg", bytes: async () => new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 30, g: 120, b: 200 } } }).jpeg().toBuffer()) };
// Fixed for the run, so repeating a write in one community replays it.
const reactionKey = randomUUID();
const announcementReactionKey = randomUUID();
const directReactionKey = randomUUID();
const editKey = randomUUID();

const meetupsPath = ({ communityId }: EndpointWorld) => "/api/communities/" + communityId + "/meetups";
const ballotsPath = ({ communityId }: EndpointWorld) => "/api/communities/" + communityId + "/meetup-ballots";
const sharingPath = ({ communityId }: EndpointWorld) => "/api/communities/" + communityId + "/attendance-sharing/me";

/** A Meetup organized by the community's owner, so the member who calls the endpoints is never its organizer. Written directly so it exists whatever the switches say. */
function organizedMeetup({ app, communityId }: SuiteWorld, startAt: Date, status: "proposed" | "confirmed") {
  const organizer = app.db.select({ id: membership.id }).from(membership).where(and(eq(membership.communityId, communityId), eq(membership.role, "owner"))).get();
  if (!organizer) throw new Error("The community has no owner.");
  const now = new Date();
  const id = randomUUID();
  app.db.insert(meetup).values({
    id, communityId, organizerId: organizer.id, createOperationKey: randomUUID(), createFingerprint: randomUUID(), title: "Suite meetup", description: "",
    startAt, planningZone: "UTC", durationMinutes: 60, mode: "in-person", location: "Old gate", meetingUrl: "", status, createdAt: now, updatedAt: now,
  }).run();
  return { id, organizerId: organizer.id };
}

/** A proposed Meetup in the future that the member has not answered, for RSVP and the change notice. */
function upcomingMeetup(world: SuiteWorld) {
  return Promise.resolve({ meetupId: organizedMeetup(world, new Date("2040-01-15T15:00:00Z"), "proposed").id });
}

/** A confirmed Meetup that has started, with the member's current Yes, so the member may leave private feedback. */
function startedMeetup(world: SuiteWorld, author: SuiteMember) {
  const { id } = organizedMeetup(world, new Date(Date.now() - 2 * 60 * 60_000), "confirmed");
  world.app.db.insert(meetupRsvp).values({
    communityId: world.communityId, meetupId: id, memberId: author.membershipId, proposalRevision: 1, answer: "yes", participationMode: "in-person", version: 1,
  }).run();
  return Promise.resolve({ meetupId: id });
}

/** An open poll with two times, organized by the owner, that the member has not voted on. */
function openPoll({ app, communityId }: SuiteWorld) {
  const organizer = app.db.select({ id: membership.id }).from(membership).where(and(eq(membership.communityId, communityId), eq(membership.role, "owner"))).get();
  if (!organizer) throw new Error("The community has no owner.");
  const now = new Date();
  const ballotId = randomUUID();
  const optionId = randomUUID();
  app.db.insert(meetupBallot).values({
    id: ballotId, communityId, organizerId: organizer.id, createOperationKey: randomUUID(), createFingerprint: randomUUID(), title: "Suite poll", description: "",
    planningZone: "UTC", durationMinutes: 60, mode: "in-person", createdAt: now, updatedAt: now,
  }).run();
  app.db.insert(meetupBallotOption).values([
    { id: optionId, communityId, ballotId, startAt: new Date("2040-01-15T15:00:00Z") },
    { id: randomUUID(), communityId, ballotId, startAt: new Date("2040-01-16T15:00:00Z") },
  ]).run();
  return Promise.resolve({ ballotId, optionId });
}

const meetupDetails = {
  title: "Suite new meetup", description: "", localStart: "2040-02-15T15:00", planningZone: "America/New_York", utcOffsetMinutes: -300,
  durationMinutes: 60, mode: "in-person", location: "Old gate",
};

export const featureSuite: readonly FeatureSuiteEntry[] = [
  {
    id: "members-directory",
    endpoints: [{ method: "GET", path: ({ communityId }) => "/api/communities/" + communityId + "/members" }],
  },
  {
    id: "available-to-call",
    endpoints: [
      { method: "GET", path: ({ communityId }) => "/api/communities/" + communityId + "/available-to-call/me" },
      { method: "PUT", path: ({ communityId }) => "/api/communities/" + communityId + "/available-to-call/me", json: { on: false } },
    ],
    contribution: {
      at: mondayAfternoon,
      setUp: ({ app, communityId }, subject) => optInToCall(app, communityId, subject.membershipId, subject.accountId),
      // The profile and the choices list, which both open with the directory off.
      seenOn: async ({ app, communityId }, viewer, subject) => [
        (await profileBadges(app, communityId, viewer, subject.membershipId))?.includes("available-to-call") ?? false,
        (await directoryBadges(app, communityId, viewer, "/members/choices")).get(subject.membershipId)?.includes("available-to-call") ?? false,
      ],
    },
  },
  {
    id: "discussions",
    records: discussionRecords,
    endpoints: [
      { method: "GET", path: threads },
      { method: "POST", path: threads, json: { title: "Suite new topic", body: "Text" }, status: 201 },
      { method: "GET", path: (world) => threads(world) + "/" + world.records["threadId"] },
      { method: "PUT", path: (world) => threads(world) + "/" + world.records["threadId"] + "/outcome", jsonFrom: (world) => ({ replyId: world.records["replyId"] }) },
      { method: "GET", path: (world) => threads(world) + "/" + world.records["threadId"] + "/replies" },
      { method: "POST", path: (world) => threads(world) + "/" + world.records["threadId"] + "/replies", json: { body: "Suite new reply" }, status: 201 },
    ],
  },
  {
    // The photo routes answer every refusal with the photo-not-found code of Chat's photo store, so they are listed here with it. They also 404 when
    // Discussions is off; the suite does not run an entry whose parent is off, so feature-suite.spec.ts and discussions-switch.spec.ts cover that.
    id: "discussion-photos",
    records: discussionRecords,
    endpoints: photoRoutes(),
  },
  {
    id: "meetups",
    records: (world) => upcomingMeetup(world),
    endpoints: [
      { method: "GET", path: meetupsPath },
      { method: "POST", path: meetupsPath, json: meetupDetails, status: 201 },
      { method: "GET", path: (world) => meetupsPath(world) + "/" + world.records["meetupId"] },
      {
        method: "PUT", path: (world) => meetupsPath(world) + "/" + world.records["meetupId"] + "/rsvp",
        json: { answer: "yes", participationMode: "in-person", declineReason: null, proposalRevision: 1, expectedRsvpVersion: 0 },
      },
      { method: "PUT", path: (world) => meetupsPath(world) + "/" + world.records["meetupId"] + "/change-notice/dismiss", json: { version: 1 }, status: 204 },
    ],
  },
  {
    id: "find-a-time",
    records: (world) => openPoll(world),
    endpoints: [
      { method: "GET", path: ballotsPath },
      {
        method: "POST", path: ballotsPath, status: 201,
        json: {
          title: "Suite new poll", description: "", planningZone: "America/New_York", durationMinutes: 60, mode: "online",
          options: [{ localStart: "2040-03-15T15:00", utcOffsetMinutes: -240 }, { localStart: "2040-03-16T15:00", utcOffsetMinutes: -240 }],
        },
      },
      { method: "GET", path: (world) => ballotsPath(world) + "/" + world.records["ballotId"] },
      { method: "PUT", path: (world) => ballotsPath(world) + "/" + world.records["ballotId"] + "/response", jsonFrom: (world) => ({ optionIds: [world.records["optionId"]], expectedVersion: 0 }) },
    ],
  },
  {
    id: "meetup-feedback",
    records: startedMeetup,
    endpoints: [
      { method: "PUT", path: (world) => meetupsPath(world) + "/" + world.records["meetupId"] + "/feedback", json: { body: "Suite note", expectedVersion: 0 } },
    ],
  },
  {
    id: "meetup-photos",
    records: upcomingMeetup,
    endpoints: [{ method: "GET", path: (world) => meetupsPath(world) + "/" + world.records["meetupId"] + "/photos" }],
  },
  {
    id: "attendee-names",
    endpoints: [
      { method: "GET", path: sharingPath },
      { method: "PUT", path: sharingPath, json: { shown: false, expectedShown: true } },
    ],
  },
  {
    // The event streams never end, so chat-switch.spec.ts covers them; reports stay reachable to owners and staff.
    id: "chat",
    records: feedRecords,
    endpoints: [
      { method: "GET", path: (world) => feedPath(world) + "/messages" },
      { method: "POST", path: (world) => feedPath(world) + "/messages", json: { body: "Suite new message" }, status: 201 },
      { method: "GET", path: (world) => feedPath(world) + "/changes?after=0" },
      { method: "GET", path: (world) => feedPath(world) + "/pins" },
      { method: "GET", path: (world) => feedPath(world) + "/read" },
      { method: "PUT", path: (world) => feedPath(world) + "/read", json: { sequence: 1 } },
      { method: "PUT", path: (world) => feedPath(world) + "/messages/" + world.records["theirs"] + "/reactions", json: { emoji: "like", active: true, operationKey: reactionKey } },
      { method: "PATCH", path: (world) => feedPath(world) + "/messages/" + world.records["own"], json: { body: "Suite message, edited", expectedVersion: 1, operationKey: editKey } },
      { method: "GET", path: (world) => feedPath(world) + "/messages/" + world.records["theirs"] + "/report-preview" },
      { method: "GET", path: (world) => community(world) + "/chat/reports/mine" },
      { method: "GET", path: (world) => community(world) + "/chat/search?q=Suite" },
      { method: "GET", path: (world) => community(world) + "/chat/unread" },
    ],
  },
  {
    // Only the owner posts here, so the member reads, reacts, and reports. Its photos follow it and have no switch of their own.
    id: "announcements",
    records: feedRecords,
    endpoints: [
      { method: "GET", path: (world) => announcementsPath(world) + "/messages" },
      { method: "GET", path: (world) => announcementsPath(world) + "/changes?after=0" },
      { method: "GET", path: (world) => announcementsPath(world) + "/pins" },
      { method: "GET", path: (world) => announcementsPath(world) + "/read" },
      { method: "PUT", path: (world) => announcementsPath(world) + "/read", json: { sequence: 1 } },
      {
        method: "PUT", path: (world) => announcementsPath(world) + "/messages/" + world.records["announcement"] + "/reactions",
        json: { emoji: "like", active: true, operationKey: announcementReactionKey },
      },
      { method: "GET", path: (world) => announcementsPath(world) + "/messages/" + world.records["announcement"] + "/report-preview" },
      { method: "GET", path: (world) => announcementsPath(world) + "/messages/" + world.records["announcement"] + "/photo", offCode: photoNotFound },
    ],
  },
  {
    // Nests under Chat (decision 5). Chat hosts the route that reports one of its messages.
    id: "direct-messages",
    records: directRecords,
    endpoints: [
      { method: "GET", path: directPath },
      { method: "POST", path: directPath, jsonFrom: (world) => ({ memberId: world.records["ownerId"] }) },
      { method: "GET", path: (world) => directPath(world) + "/summary" },
      { method: "GET", path: conversationPath },
      { method: "GET", path: (world) => conversationPath(world) + "/messages" },
      { method: "POST", path: (world) => conversationPath(world) + "/messages", json: { body: "Suite new direct message" }, status: 201 },
      { method: "GET", path: (world) => conversationPath(world) + "/changes?after=0" },
      { method: "GET", path: (world) => conversationPath(world) + "/read" },
      { method: "PUT", path: (world) => conversationPath(world) + "/read", json: { sequence: 1 } },
      {
        method: "PUT", path: (world) => conversationPath(world) + "/messages/" + world.records["directId"] + "/reactions",
        json: { emoji: "like", active: true, operationKey: directReactionKey },
      },
      { method: "GET", path: (world) => conversationPath(world) + "/messages/" + world.records["directId"] + "/report-preview" },
      { method: "PUT", path: (world) => conversationPath(world) + "/mute" },
      { method: "DELETE", path: (world) => conversationPath(world) + "/mute" },
      { method: "PUT", path: (world) => conversationPath(world) + "/block" },
      { method: "DELETE", path: (world) => conversationPath(world) + "/block" },
    ],
  },
  {
    // The photo routes answer every refusal with the photo-not-found code of Chat's photo store.
    id: "direct-message-photos",
    records: directRecords,
    endpoints: [
      { method: "POST", path: (world) => conversationPath(world) + "/photos", status: 201, offCode: photoNotFound, ownOffCode: chatPhotosOffCode, upload: jpeg },
      { method: "GET", path: (world) => conversationPath(world) + "/messages/" + world.records["directId"] + "/photo", offCode: photoNotFound },
    ],
  },
  {
    id: "chat-photos",
    records: feedRecords,
    endpoints: [
      { method: "POST", path: (world) => feedPath(world) + "/photos", status: 201, offCode: photoNotFound, ownOffCode: chatPhotosOffCode, upload: jpeg },
      { method: "GET", path: (world) => feedPath(world) + "/messages/" + world.records["theirs"] + "/photo", offCode: photoNotFound },
    ],
  },
  {
    // Automatic posts have no endpoints of their own: the suite makes one happen and looks for the post.
    id: "join-notices",
    endpoints: [],
    effect: joinNoticePosted,
  },
  {
    id: "attendance-notices",
    endpoints: [],
    effect: attendanceNoticePosted,
  },
  {
    // The owner's switch only: the celebrated field and each member's consent are kept while it is off.
    id: "celebrations",
    records: celebrationRecords,
    endpoints: [
      { method: "PUT", path: (world) => community(world) + "/profile-dates/me/" + world.records["fieldId"] + "/celebration", json: { consent: true } },
    ],
  },
  {
    id: "daily-tip",
    endpoints: [{ method: "GET", path: (world) => community(world) + "/chat/daily-tips" }],
  },
  {
    id: "daily-roundup",
    endpoints: [],
    async effect(world, owner) {
      world.app.publishDueScheduledPosts(new Date("2040-01-15T12:00:00Z"));
      const page = await world.app.request(feedPath(world) + "/messages", { cookie: owner.cookie });
      return page.ok && chatPageSchema.parse(await page.json()).items.some(({ notice }) => notice?.kind === "daily-roundup");
    },
  },
];

function photoRoutes(): FeatureSuiteEntry["endpoints"] {
  return [
    { method: "POST", path: (world) => threads(world) + "/photos", status: 201, offCode: photoNotFound, ownOffCode: chatPhotosOffCode, upload: jpeg },
    { method: "GET", path: (world) => threads(world) + "/" + world.records["threadId"] + "/photo", offCode: photoNotFound },
    { method: "GET", path: (world) => threads(world) + "/" + world.records["threadId"] + "/replies/" + world.records["replyId"] + "/photo", offCode: photoNotFound },
  ];
}
