import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { chatMessageSchema } from "../../../../libs/contracts/src/chat.js";
import { meetupDetailSchema, meetupWriteResultSchema } from "../../../../libs/contracts/src/meetup.js";
import { mentionSuggestionsSchema } from "../../../../libs/contracts/src/mention.js";
import { chatReportListSchema, chatReportReceiptSchema, chatUnreadSummarySchema, staffChatReportListSchema } from "#chat/contracts";
import { communitiesDashboardSchema, communityUnreadTotalsSchema } from "#communities/contracts";
import { invitationPreviewSchema } from "#invitations/contracts";
import { community, membership, user } from "#platform/api/schema";
import { chatMessage, chatReadPosition, meetupRsvp } from "../db/schema.js";
import { openDirectFixture } from "../testing/direct-messages.js";
import type { DirectFixture, DirectName } from "../testing/direct-messages.js";

// What turning Chat off or locking it reaches, with the whole app: Chat and Direct Messages, the posts other features ask Chat
// for, reports, and the shared screens. The switch itself is tested in libs/communities/api.
let f: DirectFixture;
let a = "";
let b = "";

beforeAll(async () => {
  f = await openDirectFixture("chat-switch");
  a = f.communityId;
  b = f.otherCommunityId;
});
afterAll(async () => f?.close());

const chatOf = (id: string, feed = "community") => `/api/communities/${id}/chat/${feed}`;
const meetupsOf = (id: string) => `/api/communities/${id}/meetups`;
const later = () => new Date(Date.now() + 11_000);
const schedule = {
  title: "Garden walk", description: "", localStart: "2040-01-15T15:00", planningZone: "America/New_York",
  utcOffsetMinutes: -300, durationMinutes: 60, mode: "in-person", location: "Old gate",
};

async function setChat(id: string, mode: "on" | "off") {
  // "other" owns the second community.
  const cookie = id === b ? f.cookies.other : f.cookies.owner;
  const response = await f.app.request(`/api/communities/${id}/features/chat`, { method: "PATCH", cookie, json: { mode, expectedMode: mode === "on" ? "off" : "on" } });
  expect(response.status).toBe(200);
}

async function staffAccess(id: string, availability: object, expected: object) {
  const response = await f.app.request(`/api/staff/communities/${id}/access`, {
    method: "PATCH", cookie: f.cookies.staff, json: { plan: "standard", availability, expected: { plan: "standard", availability: expected } },
  });
  expect(response.status).toBe(200);
}

const both = [["off by the owner", "owner"], ["locked by staff", "staff"]] as const;

/** Turns Chat off for the length of `body`, by the owner or by staff, and back on after. */
async function whileOff(how: "owner" | "staff", id: string, body: () => Promise<void>) {
  const set = (off: boolean) => how === "owner"
    ? setChat(id, off ? "off" : "on")
    : staffAccess(id, off ? { chat: "unavailable" } : {}, off ? {} : { chat: "unavailable" });
  await set(true);
  try {
    await body();
  } finally {
    await set(false);
  }
}

function call(name: DirectName, path: string, init: { method?: string; json?: object } = {}) {
  return f.app.request(path, { cookie: f.cookies[name], headers: { "idempotency-key": randomUUID() }, ...init });
}

async function post(name: DirectName, id: string, body: string, feed = "community") {
  const response = await call(name, chatOf(id, feed) + "/messages", { json: { body } });
  expect(response.status).toBe(201);
  return chatMessageSchema.parse(await response.json());
}

async function plan(id: string, name: DirectName, title: string) {
  const response = await call(name, meetupsOf(id), { json: { ...schedule, title } });
  expect(response.status).toBe(201);
  return meetupWriteResultSchema.parse(await response.json()).id;
}

async function answer(id: string, meetupId: string, name: DirectName, reply: "yes" | "no" = "yes") {
  const current = meetupDetailSchema.parse(await (await call(name, `${meetupsOf(id)}/${meetupId}`)).json());
  const response = await call(name, `${meetupsOf(id)}/${meetupId}/rsvp`, {
    method: "PUT",
    json: {
      answer: reply, participationMode: reply === "yes" ? "in-person" : null, declineReason: null,
      proposalRevision: current.proposalRevision, expectedRsvpVersion: current.ownRsvp.version,
    },
  });
  expect(response.status).toBe(200);
}

const attendanceRows = (id: string, meetupId: string) => f.app.db.select().from(chatMessage)
  .where(and(eq(chatMessage.communityId, id), eq(chatMessage.noticeKind, "meetup-attendance"), eq(chatMessage.noticeMeetupId, meetupId))).all();
const dueTimes = (id: string, meetupId: string) => f.app.db.select({ due: meetupRsvp.chatNoticeDueAt }).from(meetupRsvp)
  .where(and(eq(meetupRsvp.communityId, id), eq(meetupRsvp.meetupId, meetupId))).all().map(({ due }) => due);

let newcomers = 0;
/** A new account invited to the community by its owner. */
async function invited(id: string) {
  newcomers += 1;
  const address = `chat-switch-newcomer-${newcomers}@example.test`;
  await f.app.register(address);
  const cookie = await f.app.signIn(address);
  expect((await f.app.request(`/api/communities/${id}/invitations`, { cookie: f.cookies.owner, json: { email: address } })).status).toBe(201);
  const mail = f.app.inbox.messages.findLast((item) => item.to === address);
  const token = mail ? new URL(mail.text.trim()).pathname.split("/").at(-1) : undefined;
  if (!token) throw new Error("Missing invitation token");
  return { address, cookie, token };
}

/** A new account accepts an invitation to the community and returns its new membership. */
async function newcomer(id: string) {
  const { address, cookie, token } = await invited(id);
  const accepted = await f.app.request(`/api/invitations/${token}/accept`, {
    cookie, json: { displayName: "Newcomer " + newcomers, guidelinesAccepted: true, guidelines: "Be kind." },
  });
  expect(accepted.status).toBe(201);
  const account = f.app.db.select().from(user).where(eq(user.email, address)).get();
  const row = account ? f.app.db.select().from(membership).where(and(eq(membership.communityId, id), eq(membership.accountId, account.id))).get() : undefined;
  if (!row) throw new Error("Missing membership for " + address);
  return row.id;
}
const joinNotices = (memberId: string) => f.app.db.select().from(chatMessage)
  .where(and(eq(chatMessage.authorId, memberId), eq(chatMessage.noticeKind, "member-joined"))).all();

// Reads whole SSE events from a stream, keeping one read in flight across timeouts so no chunk is lost.
async function subscribe(name: DirectName, path: string) {
  const response = await call(name, path);
  expect(response.status).toBe(200);
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Expected an SSE body");
  const decoder = new TextDecoder();
  let buffer = "";
  let pending: Promise<ReadableStreamReadResult<Uint8Array>> | undefined;
  return {
    // The raw text of the next wake-up event, or "closed" or "timeout".
    async next(timeout = 2_000): Promise<string> {
      for (;;) {
        const boundary = buffer.indexOf("\n\n");
        if (boundary >= 0) {
          const raw = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          if (raw.startsWith("event: wakeup")) return raw;
          continue;
        }
        pending ??= reader.read();
        const result = await Promise.race([pending, new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), timeout))]);
        if (result === "timeout") return "timeout";
        pending = undefined;
        if (result.done) return "closed";
        buffer += decoder.decode(result.value, { stream: true });
      }
    },
    cancel: () => reader.cancel(),
  };
}

it.each(both)("hides Chat and Direct Messages while Chat is %s, and keeps every message for when it is on again", async (_name, how) => {
  const kept = await post("bob", a, "Kept " + _name);
  const conversationId = await f.between("alice", "bob");
  const direct = await f.message(await f.send("bob", conversationId, "Private " + _name));
  const dm = `/api/communities/${a}/direct-messages`;
  await whileOff(how, a, async () => {
    for (const [method, path] of [
      ["HEAD", chatOf(a) + "/events"], ["HEAD", chatOf(a, "announcements") + "/events"], ["GET", chatOf(a) + "/events"],
      ["HEAD", `/api/communities/${a}/chat-arrivals`], ["GET", `/api/communities/${a}/chat-arrivals`],
      ["GET", chatOf(a) + "/messages"], ["GET", `/api/communities/${a}/chat/unread`],
      ["HEAD", dm + "/events"], ["GET", dm + "/events"], ["GET", dm], ["GET", dm + "/summary"],
      ["GET", `${dm}/${conversationId}/messages`], ["GET", `${dm}/${conversationId}/messages/${direct.id}/report-preview`],
    ] as const) {
      const answered = await call("alice", path, { method });
      expect([method, path, answered.status]).toEqual([method, path, 404]);
      if (method !== "HEAD") expect(await answered.json()).toEqual({ code: "COMMUNITY_NOT_FOUND" });
    }
    // The other community is untouched.
    expect((await call("alice", chatOf(b) + "/messages")).status).toBe(200);
    expect((await call("alice", `/api/communities/${b}/chat-arrivals`, { method: "HEAD" })).status).toBe(204);
    expect((await call("alice", `/api/communities/${b}/direct-messages/summary`)).status).toBe(200);
  });
  expect(await (await call("alice", chatOf(a) + "/messages")).text()).toContain(kept.id);
  expect(await (await call("alice", `${dm}/${conversationId}/messages`)).text()).toContain("Private " + _name);
});

it.each(both)("keeps mention suggestions, which Discussions uses too, while Chat is %s", async (_name, how) => {
  await whileOff(how, a, async () => {
    const response = await call("alice", `/api/communities/${a}/mention-suggestions?q=Bo`);
    expect(response.status).toBe(200);
    expect(mentionSuggestionsSchema.parse(await response.json()).items.map(({ displayName }) => displayName)).toContain("Bob");
    // Still only for members of the community.
    expect((await call("carol", `/api/communities/${b}/mention-suggestions?q=Bo`)).status).toBe(404);
  });
});

it("closes an open Chat event stream at its next wake-up once Chat is off", async () => {
  const stream = await subscribe("bob", chatOf(a) + "/events");
  try {
    expect(await stream.next()).toContain("event: wakeup");
    await setChat(a, "off");
    try {
      // Joining wakes the Community Chat feed; the stream checks access again before it sends anything.
      await newcomer(a);
      expect(await stream.next()).toBe("closed");
    } finally {
      await setChat(a, "on");
    }
  } finally {
    await stream.cancel();
  }
});

it.each(both)("leaves Chat history out of an invitation preview while Chat is %s", async (_name, how) => {
  const { cookie, token } = await invited(a);
  const preview = async () => {
    const response = await f.app.request(`/api/invitations/${token}`, { cookie });
    expect(response.status).toBe(200);
    return invitationPreviewSchema.parse(await response.json());
  };
  expect((await preview()).chatHistory).toBe("all");
  await whileOff(how, a, async () => {
    expect(Object.keys(await preview()).sort()).toEqual(["guidelines", "name", "purpose"]);
  });
  expect((await preview()).chatHistory).toBe("all");
});

it.each(both)("joins a member while Chat is %s with read positions and without a join notice, then or after", async (_name, how) => {
  let memberId = "";
  await whileOff(how, a, async () => {
    memberId = await newcomer(a);
    expect(joinNotices(memberId)).toEqual([]);
    const positions = f.app.db.select().from(chatReadPosition).where(and(eq(chatReadPosition.communityId, a), eq(chatReadPosition.memberId, memberId))).all();
    expect(positions.map(({ feed }) => feed).sort()).toEqual(["announcements", "community"]);
  });
  expect(joinNotices(memberId)).toEqual([]);
  // With Chat on, a join posts its notice as before.
  expect(joinNotices(await newcomer(a))).toHaveLength(1);
});

it.each(both)("saves Meetups and answers while Chat is %s, and posts no attendance notice then or after", async (_name, how) => {
  let meetupId = "";
  await whileOff(how, a, async () => {
    meetupId = await plan(a, "alice", "Planned while Chat is " + _name);
    await answer(a, meetupId, "bob");
    expect(dueTimes(a, meetupId).filter((due) => due !== null)).toHaveLength(1);
    expect(f.app.publishDueAttendance(later())).toBe(0);
    expect(attendanceRows(a, meetupId)).toEqual([]);
    expect(dueTimes(a, meetupId)).toEqual([null]);
  });
  expect(f.app.publishDueAttendance(later())).toBe(0);
  expect(attendanceRows(a, meetupId)).toEqual([]);
  // With Chat on, the next answer posts as before.
  await answer(a, meetupId, "carol");
  expect(f.app.publishDueAttendance(later())).toBe(1);
  expect(attendanceRows(a, meetupId).map(({ authorId }) => authorId)).toEqual([f.member("carol", a).id]);
});

it("withdraws a posted attendance notice while Chat is off, and it stays withdrawn when Chat is on again", async () => {
  const meetupId = await plan(a, "alice", "Withdrawn while off");
  await answer(a, meetupId, "bob");
  expect(f.app.publishDueAttendance(later())).toBe(1);
  expect(attendanceRows(a, meetupId).map(({ removedAt }) => removedAt)).toEqual([null]);
  await whileOff("owner", a, async () => {
    await answer(a, meetupId, "bob", "no");
    expect(attendanceRows(a, meetupId).map(({ removedAt }) => removedAt !== null)).toEqual([true]);
  });
  expect(attendanceRows(a, meetupId).map(({ removedAt }) => removedAt !== null)).toEqual([true]);
  expect(f.app.publishDueAttendance(later())).toBe(0);
  expect(await (await call("carol", chatOf(a) + "/messages")).text()).not.toContain(meetupId);
});

it.each(both)("refuses a new report while Chat is %s, and keeps open reports with the owner and staff", async (_name, how) => {
  const fromBob = await post("bob", a, "Unkind " + _name);
  const fromOwner = await post("owner", a, "Owner says " + _name);
  const submit = (messageId: string) => call("alice", chatOf(a) + `/messages/${messageId}/reports`, { json: { expectedMessageVersion: 1, reason: "Unkind" } });
  const forOwner = await submit(fromBob.id);
  expect(forOwner.status).toBe(201);
  const ownerReport = chatReportReceiptSchema.parse(await forOwner.json()).id;
  const forStaff = await submit(fromOwner.id);
  expect(forStaff.status).toBe(201);
  const staffReport = chatReportReceiptSchema.parse(await forStaff.json()).id;
  const reports = `/api/communities/${a}/chat/reports`;
  await whileOff(how, a, async () => {
    const late = await post("bob", b, "Elsewhere " + _name);
    for (const [method, path] of [
      ["GET", chatOf(a) + `/messages/${fromBob.id}/report-preview`], ["POST", chatOf(a) + `/messages/${fromBob.id}/reports`], ["GET", reports + "/mine"],
    ] as const) {
      const answered = await call("alice", path, method === "POST" ? { json: { expectedMessageVersion: 1 } } : {});
      expect([method, path, answered.status]).toEqual([method, path, 404]);
      expect(await answered.json()).toEqual({ code: "COMMUNITY_NOT_FOUND" });
    }
    // Reporting in the other community is untouched.
    expect((await call("alice", chatOf(b) + `/messages/${late.id}/report-preview`)).status).toBe(200);
    // The owner still reviews and resolves what is open.
    const list = await call("owner", reports);
    expect(list.status).toBe(200);
    expect(chatReportListSchema.parse(await list.json()).items.map(({ id }) => id)).toContain(ownerReport);
    expect((await call("owner", reports + "/summary")).status).toBe(200);
    expect((await call("owner", reports + `/${ownerReport}`)).status).toBe(200);
    expect((await call("owner", reports + `/${ownerReport}/resolve`, { json: { outcome: "no-action", expectedVersion: 1 } })).status).toBe(200);
    // And staff still see a report about the only owner.
    const staff = await call("staff", "/api/staff/chat-reports");
    expect(staff.status).toBe(200);
    expect(staffChatReportListSchema.parse(await staff.json()).items.map(({ id }) => id)).toContain(staffReport);
  });
});

it("keeps one community's Chat switch out of another's unread totals, dashboard, and arrivals", async () => {
  // Alice belongs to both communities and has unread messages in each.
  await post("bob", a, "Unread in A");
  await post("owner", a, "News in A", "announcements");
  await post("bob", b, "Unread in B");
  await post("other", b, "News in B", "announcements");
  const slugOf = (id: string) => f.app.db.select({ slug: community.slug }).from(community).where(eq(community.id, id)).get()?.slug ?? "";
  const totals = async () => {
    const response = await call("alice", "/api/me/communities/unread");
    expect(response.status).toBe(200);
    return new Map(communityUnreadTotalsSchema.parse(await response.json()).map(({ communitySlug, unread }) => [communitySlug, unread]));
  };
  const dashboard = async (feed: "chat" | "announcements") => {
    const response = await call("alice", "/api/me/communities/dashboard");
    expect(response.status).toBe(200);
    const page = communitiesDashboardSchema.parse(await response.json());
    return (feed === "chat" ? page.unreadCommunityChat : page.unreadAnnouncements).map(({ communityId }) => communityId);
  };
  const chatUnread = async (id: string) => {
    const { announcements, community: unread } = chatUnreadSummarySchema.parse(await (await call("alice", `/api/communities/${id}/chat/unread`)).json());
    return announcements + unread;
  };
  const before = await totals();
  const inA = await chatUnread(a);
  expect(inA).toBeGreaterThan(0);
  for (const feed of ["chat", "announcements"] as const) expect(await dashboard(feed)).toEqual(expect.arrayContaining([a, b]));
  await setChat(a, "off");
  try {
    const off = await totals();
    // A keeps only what its other areas count; B is unchanged.
    expect(off.get(slugOf(a)) ?? 0).toBe((before.get(slugOf(a)) ?? 0) - inA);
    expect(off.get(slugOf(b))).toBe(before.get(slugOf(b)));
    for (const feed of ["chat", "announcements"] as const) {
      const listed = await dashboard(feed);
      expect(listed).not.toContain(a);
      expect(listed).toContain(b);
    }
    expect((await call("alice", `/api/communities/${a}/chat-arrivals`, { method: "HEAD" })).status).toBe(404);
    expect((await call("alice", `/api/communities/${b}/chat-arrivals`, { method: "HEAD" })).status).toBe(204);
  } finally {
    await setChat(a, "on");
  }
  expect(await totals()).toEqual(before);
});
