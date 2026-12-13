import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { chatMessageSchema, chatPageSchema, chatPhotoUploadSchema } from "../../../../libs/contracts/src/chat.js";
import { meetupDetailSchema, meetupWriteResultSchema } from "../../../../libs/contracts/src/meetup.js";
import { chatPinsPageSchema, chatReportDetailSchema, chatReportReceiptSchema, chatSearchPageSchema, chatUnreadSummarySchema, staffChatReportListSchema } from "#chat/contracts";
import { communityUnreadTotalsSchema, dashboardUnreadCommunitiesSchema } from "#communities/contracts";
import { community } from "#platform/api/schema";
import { chatMessage, meetupRsvp } from "../db/schema.js";
import { mondayAfternoon, optInToCall, profileBadges } from "../testing/community-world.js";
import { openDirectFixture } from "../testing/direct-messages.js";
import type { DirectFixture, DirectName } from "../testing/direct-messages.js";

// The Chat sub-features (Slice 10) with the whole app: what Announcements off reaches, the obligations Direct Messages keeps
// while off, report evidence while photos are off, and automatic posts while Meetups is off. The feature suite covers each
// switch's own endpoints; chat-notices, chat-photos, photos-everywhere, chat-celebrations, and direct-message-access the rest.
let f: DirectFixture;
let a = "";
let b = "";

beforeAll(async () => {
  f = await openDirectFixture("chat-sub-features");
  a = f.communityId;
  b = f.otherCommunityId;
});
afterAll(async () => f?.close());
afterEach(() => vi.useRealTimers());

const chatOf = (id: string, feed = "community") => `/api/communities/${id}/chat/${feed}`;
const later = () => new Date(Date.now() + 11_000);

function call(name: DirectName, path: string, init: { method?: string; json?: object } = {}) {
  return f.app.request(path, { cookie: f.cookies[name], headers: { "idempotency-key": randomUUID() }, ...init });
}

/** The owner of the community switches one of its features on the Features page. */
async function setFeature(id: string, feature: string, mode: "on" | "off") {
  const cookie = id === b ? f.cookies.other : f.cookies.owner;
  const response = await f.app.request(`/api/communities/${id}/features/${feature}`, { method: "PATCH", cookie, json: { mode, expectedMode: mode === "on" ? "off" : "on" } });
  expect(response.status).toBe(200);
}

async function whileOff(id: string, feature: string, body: () => void | Promise<void>) {
  await setFeature(id, feature, "off");
  try {
    await body();
  } finally {
    await setFeature(id, feature, "on");
  }
}

async function post(name: DirectName, id: string, body: string, feed = "community") {
  const response = await call(name, chatOf(id, feed) + "/messages", { json: { body } });
  expect(response.status).toBe(201);
  return chatMessageSchema.parse(await response.json());
}

it("hides Announcements and its posts everywhere while off, in that community only, and returns posts, pins, and read positions with it", async () => {
  const first = await post("owner", a, "First news", "announcements");
  const pinned = await call("owner", chatOf(a, "announcements") + `/messages/${first.id}/pin`, { method: "PUT", json: { pinned: true, operationKey: randomUUID() } });
  expect(pinned.status).toBe(200);
  const second = await post("owner", a, "Second news", "announcements");
  await post("other", b, "News elsewhere", "announcements");
  expect((await call("alice", chatOf(a, "announcements") + "/read", { method: "PUT", json: { sequence: first.sequence } })).status).toBe(200);
  // Alice reports the owner's announcement, which goes to staff.
  const reported = await call("alice", chatOf(a, "announcements") + `/messages/${second.id}/reports`, { json: { expectedMessageVersion: 1, reason: "Unkind" } });
  expect(reported.status).toBe(201);
  const reportId = chatReportReceiptSchema.parse(await reported.json()).id;
  const unread = async (id: string) => chatUnreadSummarySchema.parse(await (await call("alice", `/api/communities/${id}/chat/unread`)).json());
  const totals = async () => {
    const response = await call("alice", "/api/me/communities/unread");
    expect(response.status).toBe(200);
    return communityUnreadTotalsSchema.parse(await response.json());
  };
  const dashboard = async () => dashboardUnreadCommunitiesSchema.parse(await (await call("alice", "/api/me/communities/dashboard/announcements")).json())
    .map(({ communityId }) => communityId);
  const search = async () => chatSearchPageSchema.parse(await (await call("alice", `/api/communities/${a}/chat/search?q=news`)).json()).items.map(({ id }) => id);
  const before = await unread(a);
  expect(before.announcements).toBeGreaterThanOrEqual(1);
  const slug = f.app.db.select({ slug: community.slug }).from(community).where(eq(community.id, a)).get()?.slug;
  const totalOf = async () => (await totals()).find(({ communitySlug }) => communitySlug === slug)?.unread ?? 0;
  const totalBefore = await totalOf();
  expect(await dashboard()).toEqual(expect.arrayContaining([a, b]));
  expect(await search()).toEqual(expect.arrayContaining([first.id, second.id]));

  await whileOff(a, "announcements", async () => {
    for (const [method, path, json] of [
      ["GET", chatOf(a, "announcements") + "/messages"], ["GET", chatOf(a, "announcements") + "/changes?after=0"],
      ["GET", chatOf(a, "announcements") + "/pins"], ["GET", chatOf(a, "announcements") + "/read"], ["HEAD", chatOf(a, "announcements") + "/events"],
      ["GET", chatOf(a, "announcements") + "/events"], ["PUT", chatOf(a, "announcements") + "/read", { sequence: second.sequence }],
      ["GET", chatOf(a, "announcements") + `/messages/${second.id}/report-preview`],
    ] as const satisfies ReadonlyArray<readonly [string, string, object?]>) {
      const response = await call("alice", path, { method, ...(json ? { json } : {}) });
      expect([method, path, response.status]).toEqual([method, path, 404]);
    }
    // The owner cannot post there either.
    expect((await call("owner", chatOf(a, "announcements") + "/messages", { json: { body: "While off" } })).status).toBe(404);
    expect((await unread(a)).announcements).toBe(0);
    expect((await unread(a)).community).toBe(before.community);
    expect(await totalOf()).toBe(totalBefore - before.announcements);
    const listed = await dashboard();
    expect(listed).not.toContain(a);
    expect(listed).toContain(b);
    expect(await search()).toEqual([]);
    // Community Chat carries on, and the other community keeps its Announcements.
    expect((await call("alice", chatOf(a) + "/messages")).status).toBe(200);
    expect((await call("alice", chatOf(b, "announcements") + "/messages")).status).toBe(200);
    // Staff still review the report already made.
    const staff = await call("staff", "/api/staff/chat-reports");
    expect(staffChatReportListSchema.parse(await staff.json()).items.map(({ id }) => id)).toContain(reportId);
    expect((await call("staff", `/api/staff/chat-reports/${reportId}`)).status).toBe(200);
  });

  const page = chatPageSchema.parse(await (await call("alice", chatOf(a, "announcements") + "/messages")).json());
  expect(page.items.map(({ id }) => id)).toEqual(expect.arrayContaining([first.id, second.id]));
  expect(page.readSequence).toBe(first.sequence);
  expect(chatPinsPageSchema.parse(await (await call("alice", chatOf(a, "announcements") + "/pins")).json()).items.map(({ id }) => id)).toEqual([first.id]);
  expect(await unread(a)).toEqual(before);
  expect(await totalOf()).toBe(totalBefore);
  expect(await dashboard()).toEqual(expect.arrayContaining([a, b]));
});

it("keeps a blocked pair apart on shared screens while Direct Messages is off", async () => {
  await setFeature(a, "available-to-call", "on");
  const dave = f.member("dave");
  try {
    optInToCall(f.app, a, dave.id, dave.accountId);
    const conversationId = await f.between("alice", "dave");
    expect((await call("dave", f.base() + `/${conversationId}/block`, { method: "PUT" })).status).toBe(200);
    await whileOff(a, "direct-messages", async () => {
      vi.useFakeTimers({ toFake: ["Date"], now: mondayAfternoon });
      const alice = { accountId: f.member("alice").accountId, cookie: f.cookies.alice };
      const carol = { accountId: f.member("carol").accountId, cookie: f.cookies.carol };
      expect(await profileBadges(f.app, a, alice, dave.id) ?? []).not.toContain("available-to-call");
      expect(await profileBadges(f.app, a, carol, dave.id)).toContain("available-to-call");
      vi.useRealTimers();
    });
    expect((await call("dave", f.base() + `/${conversationId}/block`, { method: "DELETE" })).status).toBe(200);
  } finally {
    await setFeature(a, "available-to-call", "off");
  }
});

it("keeps a reported direct message's text and photo for the owner while Direct Messages or its photos are off", async () => {
  const conversationId = await f.between("bob", "carol");
  const jpeg = await sharp({ create: { width: 12, height: 8, channels: 3, background: { r: 10, g: 90, b: 30 } } }).jpeg().toBuffer();
  const upload = await f.app.request(f.base() + `/${conversationId}/photos`, {
    cookie: f.cookies.bob, body: new Uint8Array(jpeg), headers: { "idempotency-key": randomUUID(), "content-type": "image/jpeg" },
  });
  expect(upload.status).toBe(201);
  const photo = chatPhotoUploadSchema.parse(await upload.json());
  const sent = await f.message(await f.send("bob", conversationId, "Reported with a photo", { photoId: photo.id }));
  const reported = await call("carol", f.base() + `/${conversationId}/messages/${sent.id}/reports`, { json: { expectedMessageVersion: 1, reason: "Not welcome" } });
  expect(reported.status).toBe(201);
  const report = `/api/communities/${a}/chat/reports/${chatReportReceiptSchema.parse(await reported.json()).id}`;
  for (const feature of ["direct-message-photos", "direct-messages"]) {
    await whileOff(a, feature, async () => {
      const detail = await call("owner", report);
      expect(detail.status).toBe(200);
      expect(chatReportDetailSchema.parse(await detail.json()).evidence).toMatchObject({ text: "Reported with a photo", photo: { width: 12, height: 8 } });
      const image = await call("owner", report + "/photo");
      expect(image.status).toBe(200);
      expect(image.headers.get("content-type")).toBe("image/webp");
    });
  }
});

it("settles an attendance notice that comes due while Meetups is off, so it never posts then or after", async () => {
  const meetups = `/api/communities/${a}/meetups`;
  const created = await call("alice", meetups, {
    json: {
      title: "Planned before Meetups went off", description: "", localStart: "2040-01-15T15:00", planningZone: "America/New_York",
      utcOffsetMinutes: -300, durationMinutes: 60, mode: "in-person", location: "Old gate",
    },
  });
  expect(created.status).toBe(201);
  const meetupId = meetupWriteResultSchema.parse(await created.json()).id;
  const current = meetupDetailSchema.parse(await (await call("bob", `${meetups}/${meetupId}`)).json());
  const answered = await call("bob", `${meetups}/${meetupId}/rsvp`, {
    method: "PUT", json: { answer: "yes", participationMode: "in-person", declineReason: null, proposalRevision: current.proposalRevision, expectedRsvpVersion: current.ownRsvp.version },
  });
  expect(answered.status).toBe(200);
  const notices = () => f.app.db.select().from(chatMessage)
    .where(and(eq(chatMessage.communityId, a), eq(chatMessage.noticeKind, "meetup-attendance"), eq(chatMessage.noticeMeetupId, meetupId))).all();
  const dueTimes = () => f.app.db.select({ due: meetupRsvp.chatNoticeDueAt }).from(meetupRsvp)
    .where(and(eq(meetupRsvp.communityId, a), eq(meetupRsvp.meetupId, meetupId))).all().map(({ due }) => due);
  expect(dueTimes().filter((due) => due !== null)).toHaveLength(1);
  await whileOff(a, "meetups", () => {
    expect(f.app.publishDueAttendance(later())).toBe(0);
    expect(dueTimes()).toEqual([null]);
    expect(notices()).toEqual([]);
  });
  expect(f.app.publishDueAttendance(later())).toBe(0);
  expect(notices()).toEqual([]);
});
