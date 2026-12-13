import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import type { FeatureId } from "#contracts/features";
import { chatPhoto } from "#chat/api";
import { reply, thread } from "#discussions/api";
import { directoryBadges, mondayAfternoon, optInToCall, profileBadges } from "../testing/community-world.js";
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
    /** The code of the 404 when off, for an endpoint whose route hides every refusal behind its own answer, as Chat's photo routes do. */
    offCode?: string;
  }[];
  /** For endpoints that need rows to exist: makes them by direct database setup, so it runs whether the feature is on or off. `author` is the member who calls the endpoints. */
  records?: (world: SuiteWorld, author: SuiteMember) => Promise<Record<string, string>>;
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

/** A topic and a reply, each with a stored photo, written directly so they exist whatever the switches say. */
async function discussionRecords({ app, communityId }: SuiteWorld, author: SuiteMember) {
  const now = new Date();
  const webp = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 30, g: 120, b: 200 } } }).webp().toBuffer();
  const photo = (messageId: string) => {
    const storageKey = randomUUID();
    mkdirSync(join(app.directory, "chat-photos", communityId), { recursive: true });
    writeFileSync(join(app.directory, "chat-photos", communityId, storageKey + ".webp"), webp);
    app.db.insert(chatPhoto).values({
      id: randomUUID(), communityId, uploaderId: author.membershipId, operationKey: randomUUID(), fingerprint: randomUUID(), storageKey, width: 8, height: 8,
      place: "discussion", messageId, createdAt: now,
    }).run();
  };
  const threadId = randomUUID();
  const replyId = randomUUID();
  app.db.insert(thread).values({ id: threadId, communityId, authorId: author.membershipId, title: "Suite topic", body: "Body", createdAt: now }).run();
  app.db.insert(reply).values({ id: replyId, communityId, threadId, authorId: author.membershipId, body: "Suite reply", createdAt: now }).run();
  photo(threadId);
  photo(replyId);
  return { threadId, replyId };
}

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
    // Chat hosts the photo routes and answers every refusal with the photo-not-found code, so they are listed here with it. They also 404 when
    // Discussions is off; the suite does not run an entry whose parent is off, so feature-suite.spec.ts and discussions-switch.spec.ts cover that.
    id: "discussion-photos",
    records: discussionRecords,
    endpoints: photoRoutes(),
  },
];

function photoRoutes(): FeatureSuiteEntry["endpoints"] {
  return [
    {
      method: "POST", path: (world) => threads(world) + "/photos", status: 201, offCode: photoNotFound,
      upload: { contentType: "image/jpeg", bytes: async () => new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 30, g: 120, b: 200 } } }).jpeg().toBuffer()) },
    },
    { method: "GET", path: (world) => threads(world) + "/" + world.records["threadId"] + "/photo", offCode: photoNotFound },
    { method: "GET", path: (world) => threads(world) + "/" + world.records["threadId"] + "/replies/" + world.records["replyId"] + "/photo", offCode: photoNotFound },
  ];
}
