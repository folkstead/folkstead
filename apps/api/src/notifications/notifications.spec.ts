import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createECDH, randomBytes, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { chatMessage as chatMessageRow, chatReadPosition } from "#chat/api";
import { chatMessageSchema, chatPageSchema } from "#contracts/chat";
import type { ChatFeed } from "#contracts/chat";
import { importedMessageFingerprint, noNotificationCategories, notificationTimingSchema } from "#contracts/notifications";
import { quickInviteSchema } from "#contracts/quick-invite";
import { directMessage } from "#direct-messages/api";
import { placeholderEmail } from "#platform/api";
import { community, communityActivity, membership, user } from "#platform/api/schema";
import { session } from "../db/schema/auth.js";
import { openDirectFixture } from "../testing/direct-messages.js";
import type { DirectFixture } from "../testing/direct-messages.js";
import { openTestApp } from "../testing/test-app.js";
import { chatPushEvent, dailyCheckIn, notificationLimit, notificationPreference, notificationPrompt, notificationTest, pushDevice, pushJob } from "../db/schema/notifications.js";
import type { PushDelivery, PushResult } from "./push-provider.js";

let f: DirectFixture;
const delivered: PushDelivery[] = [];
const dispatchState: Array<{ inTransaction: boolean; attempts: number | undefined }> = [];
let outcome: PushResult = { status: 201 };
let failSynchronously = false;
let interceptDelivery: ((delivery: PushDelivery) => Promise<PushResult>) | undefined;

beforeAll(async () => {
  f = await openDirectFixture("push", { push: (delivery) => {
    delivered.push(delivery);
    dispatchState.push({ inTransaction: f.app.db.$client.inTransaction, attempts: f.app.db.select({ attempts: pushJob.attempts })
      .from(pushJob).where(eq(pushJob.id, delivery.id)).get()?.attempts });
    if (failSynchronously) throw new Error("Synthetic provider failed before returning a promise");
    return interceptDelivery?.(delivery) ?? Promise.resolve(outcome);
  } });
});
afterAll(async () => { await f?.close(); });
beforeEach(() => {
  f.app.db.delete(pushDevice).run();
  f.app.db.delete(notificationPreference).run();
  f.app.db.delete(notificationLimit).run();
  f.app.db.delete(notificationPrompt).run();
  f.app.db.delete(notificationTest).run();
  f.app.db.delete(dailyCheckIn).run();
  delivered.length = 0;
  dispatchState.length = 0;
  outcome = { status: 201 };
  failSynchronously = false;
});

describe("notification privacy", () => {
  it("requires sign-in and returns the caller's active communities only", async () => {
    const path = "/api/notifications";
    expect((await f.app.request(path)).status).toBe(401);
    const response = await f.app.request(path, { cookie: f.cookies.carol });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ communities: [{ id: f.communityId, limit: "full", detail: "full", muted: false }] });
  });

  it("lets only the owner set a limit, and rejects a member's choice above that limit", async () => {
    const path = `/api/communities/${f.communityId}/notifications`;
    const set = (suffix: string, cookie: string, json: object) => f.app.request(path + suffix, { cookie, method: "PUT", json });
    expect((await set("/limit", f.cookies.alice, { limit: "private" })).status).toBe(404);
    expect((await set("/limit", f.cookies.owner, { limit: "names" })).status).toBe(200);
    expect((await set("/preferences", f.cookies.alice, { detail: "full" })).status).toBe(400);
    expect((await set("/preferences", f.cookies.staff, { muted: true })).status).toBe(404);
    const response = await set("/preferences", f.cookies.alice, { detail: "private", muted: true });
    expect(await response.json()).toMatchObject({ detail: "private", muted: true, limit: "names" });
    const other = await f.app.request(`/api/communities/${f.otherCommunityId}/notifications/preferences`, { cookie: f.cookies.alice });
    expect(await other.json()).toMatchObject({ detail: "full", limit: "full", muted: false });
  });
});

function browserSubscription() {
  const key = createECDH("prime256v1");
  return {
    endpoint: `https://updates.push.services.mozilla.com/wpush/v2/${randomBytes(32).toString("base64url")}`,
    expirationTime: null,
    keys: { p256dh: key.generateKeys().toString("base64url"), auth: randomBytes(16).toString("base64url") },
  };
}

async function registerDevice(cookie: string) {
  const subscription = browserSubscription();
  expect((await f.app.request("/api/notifications/device", { method: "PUT", cookie, json: subscription })).status).toBe(200);
  return subscription;
}

function write(cookie: string, path: string, json: object, method = "PUT") {
  return f.app.request(path, { cookie, method, json });
}

function prefs(id = f.communityId) { return `/api/communities/${id}/notifications`; }

function messagePath(id: string) { return f.base() + `/${id}/messages`; }

const devicePath = "/api/notifications/device";

async function postToFeed(feed: ChatFeed, body: string, communityId = f.communityId, extra: object = {}) {
  const response = await f.app.request(`/api/communities/${communityId}/chat/${feed}/messages`, {
    cookie: feed === "announcements" ? f.cookies.owner : f.cookies.bob,
    headers: { "idempotency-key": randomUUID() }, json: { body, ...extra },
  });
  expect(response.status).toBe(201);
  return chatMessageSchema.parse(await response.json());
}

function feedMessagePath(feed: ChatFeed, messageId: string) {
  return `/api/communities/${f.communityId}/chat/${feed}/messages/${messageId}`;
}

function chatLookup(delivery: PushDelivery) {
  const { deviceId, messageId, timingRevision } = delivery.payload;
  return `${devicePath}/${deviceId}/chat/${messageId}?timingRevision=${timingRevision}`;
}

it("groups Community Chat once per opted-in device and keeps announcement alerts independent", async () => {
  const alice = browserSubscription();
  const carol = browserSubscription();
  const bob = browserSubscription();
  const categorySettings = { directMessages: false, quickInvites: false, communityChat: true, announcements: false, reactions: false };
  expect((await write(f.cookies.alice, devicePath, { ...alice, categories: categorySettings })).status).toBe(200);
  expect((await write(f.cookies.carol, devicePath, {
    ...carol, categories: { ...categorySettings, communityChat: false, announcements: true },
  })).status).toBe(200);
  expect((await write(f.cookies.bob, devicePath, { ...bob, categories: categorySettings })).status).toBe(200);
  const at = new Date();
  vi.setSystemTime(at);
  try {
    await postToFeed("community", "First message in the window");
    vi.setSystemTime(at.getTime() + 3_000);
    const latest = await postToFeed("community", "Latest **synthetic** message");
    await postToFeed("announcements", "An independent announcement");
    await f.app.deliverPush(new Date(at.getTime() + 9_999));
    expect(delivered.map(({ device }) => device.endpoint)).toEqual([carol.endpoint]);
    vi.setSystemTime(at.getTime() + 10_000);
    await f.app.deliverPush();
    expect(delivered.map(({ device }) => device.endpoint)).toEqual([carol.endpoint, alice.endpoint]);
    const chat = delivered.find(({ device }) => device.endpoint === alice.endpoint);
    if (!chat) throw new Error("Missing grouped alert");
    const { deviceId, messageId, timingRevision } = chat.payload;
    expect(chat.payload).toEqual({ deviceId, messageId, tag: chat.id, timingRevision, kind: "chat" });
    const lookup = chatLookup(chat);
    expect((await f.app.request(lookup, { cookie: f.cookies.carol })).status).toBe(404);
    const result = await f.app.request(lookup, { cookie: f.cookies.alice });
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ path: "/c/direct-community/chat", title: "Direct community", body: "Bob: Latest synthetic message" });
    expect((await write(f.cookies.bob, feedMessagePath("community", latest.id),
      { body: "Edited text", expectedVersion: latest.version, operationKey: randomUUID() }, "PATCH")).status).toBe(200);
    expect(await (await f.app.request(lookup, { cookie: f.cookies.alice })).json()).toMatchObject({ body: "Bob: Edited text" });
    expect((await write(f.cookies.alice, prefs() + "/preferences", { chatMuted: true })).status).toBe(200);
    expect((await f.app.request(lookup, { cookie: f.cookies.alice })).status).toBe(404);
    expect(await (await f.app.request(prefs(f.otherCommunityId) + "/preferences", { cookie: f.cookies.alice })).json())
      .toMatchObject({ chatMuted: false, announcementsMuted: false });
  } finally {
    vi.useRealTimers();
  }
});

it("allows a new poll post to alert but keeps the poll question and votes out of notifications", async () => {
  const subscription = browserSubscription();
  const categories = { ...noNotificationCategories, announcements: true };
  expect((await write(f.cookies.alice, devicePath, { ...subscription, categories })).status).toBe(200);
  const poll = await postToFeed("announcements", "", f.communityId, {
    poll: { question: "Sensitive poll question", options: ["Option one", "Option two"], showResultsWhileOpen: false },
  });
  await f.app.deliverPush();
  const [announcement] = delivered;
  if (!announcement) throw new Error("Missing announcement");
  const lookup = chatLookup(announcement);
  const result = await f.app.request(lookup, { cookie: f.cookies.alice });
  expect(result.headers.get("cache-control")).toBe("private, no-store");
  expect(await result.json()).toMatchObject({ body: "New announcement from Owner" });
  const vote = { action: "vote", optionIndex: 1, operationKey: randomUUID() };
  expect((await write(f.cookies.bob, feedMessagePath("announcements", poll.id) + "/poll", vote)).status).toBe(200);
  await f.app.deliverPush();
  expect(delivered).toHaveLength(1);

  expect((await write(f.cookies.alice, prefs() + "/preferences", { announcementsMuted: true })).status).toBe(200);
  expect((await f.app.request(lookup, { cookie: f.cookies.alice })).status).toBe(404);
  await postToFeed("announcements", "Muted announcement");
  expect(f.app.db.select().from(pushJob).all()).toHaveLength(0);
  expect(await (await f.app.request(prefs() + "/preferences", { cookie: f.cookies.alice })).json()).toMatchObject({ chatMuted: false });
});

it("targets the author’s reaction devices and drops withdrawn, blocked, and imported reactions", async () => {
  const first = browserSubscription();
  const second = browserSubscription();
  const categories = { ...noNotificationCategories, reactions: true };
  expect((await write(f.cookies.bob, devicePath, { ...first, categories })).status).toBe(200);
  expect((await write(f.cookies.carol, devicePath, { ...second, categories })).status).toBe(200);
  const message = await postToFeed("community", "Message that can get reactions");
  const path = feedMessagePath("community", message.id) + "/reactions";
  const add = { emoji: "like", active: true, operationKey: randomUUID() };
  for (const cookie of [f.cookies.bob, f.cookies.alice, f.cookies.alice]) {
    expect((await write(cookie, path, add)).status).toBe(200);
  }
  await f.app.deliverPush();
  expect(delivered.map(({ device }) => device.endpoint)).toEqual([first.endpoint]);
  const [reaction] = delivered;
  if (!reaction) throw new Error("Missing reaction alert");
  const lookup = chatLookup(reaction);
  expect(await (await f.app.request(lookup, { cookie: f.cookies.bob })).json()).toMatchObject({ body: "Alice reacted 👍 to your message" });
  expect((await write(f.cookies.owner, prefs() + "/limit", { limit: "names" })).status).toBe(200);
  expect(await (await f.app.request(lookup, { cookie: f.cookies.bob })).json()).toMatchObject({ body: "Alice reacted to your message" });
  expect((await write(f.cookies.alice, path, { ...add, active: false, operationKey: randomUUID() })).status).toBe(200);
  expect((await f.app.request(lookup, { cookie: f.cookies.bob })).status).toBe(404);

  const conversation = await f.between("alice", "bob");
  expect((await write(f.cookies.bob, `${f.base()}/${conversation}/block`, {})).status).toBe(200);
  expect((await write(f.cookies.alice, path, { ...add, operationKey: randomUUID() })).status).toBe(200);
  expect(f.app.db.select().from(pushJob).all()).toHaveLength(0);
  expect((await f.app.request(`${f.base()}/${conversation}/block`, { cookie: f.cookies.bob, method: "DELETE" })).status).toBe(200);
  f.app.db.update(chatMessageRow).set({ createFingerprint: importedMessageFingerprint }).where(eq(chatMessageRow.id, message.id)).run();
  expect((await write(f.cookies.carol, path, { ...add, operationKey: randomUUID() })).status).toBe(200);
  expect(f.app.db.select().from(pushJob).all()).toHaveLength(0);
});

it("applies direct-message mute and blocks to reaction references even with Direct messages disabled", async () => {
  const subscription = browserSubscription();
  const categories = { ...noNotificationCategories, reactions: true };
  expect((await write(f.cookies.bob, devicePath, { ...subscription, categories })).status).toBe(200);
  const conversation = await f.between("bob", "alice");
  const dm = await f.message(await f.send("bob", conversation, "Direct reaction target"));
  const base = `${f.base()}/${conversation}`;
  const path = `${base}/messages/${dm.id}/reactions`;
  const react = (emoji: string) => write(f.cookies.alice, path, { emoji, active: true, operationKey: randomUUID() });
  expect((await react("like")).status).toBe(200);
  await f.app.deliverPush();
  const [reaction] = delivered;
  if (!reaction) throw new Error("Missing direct reaction alert");
  const lookup = chatLookup(reaction);
  expect(await (await f.app.request(lookup, { cookie: f.cookies.bob })).json()).toMatchObject({
    path: `/c/direct-community/chat/messages/${conversation}`, body: "Alice reacted 👍 to your message",
  });

  expect((await write(f.cookies.bob, base + "/mute", {})).status).toBe(200);
  expect((await f.app.request(lookup, { cookie: f.cookies.bob })).status).toBe(404);
  expect((await react("laugh")).status).toBe(200);
  expect(f.app.db.select().from(pushJob).all()).toHaveLength(0);
  expect((await f.app.request(base + "/mute", { cookie: f.cookies.bob, method: "DELETE" })).status).toBe(200);
  expect((await react("love")).status).toBe(200);
  expect((await write(f.cookies.alice, base + "/block", {})).status).toBe(200);
  await f.app.deliverPush();
  expect(delivered).toHaveLength(1);
  expect((await f.app.request(lookup, { cookie: f.cookies.bob })).status).toBe(404);
  expect((await f.app.request(base + "/block", { cookie: f.cookies.alice, method: "DELETE" })).status).toBe(200);
});

it("rechecks feed focus, history, and timing independently of the device’s other categories", async () => {
  const subscription = browserSubscription();
  const cookie = f.cookies.alice;
  const categories = { ...noNotificationCategories, communityChat: true, announcements: true };
  expect((await write(cookie, devicePath, { ...subscription, categories })).status).toBe(200);
  const { endpoint } = subscription;
  const tabId = randomUUID();
  const report = (revision: number, path: string | null) => write(cookie, `${devicePath}/focus`, { endpoint, tabId, revision, path }, "POST");
  const path = "/c/direct-community/chat";
  expect((await report(1, path)).status).toBe(204);
  await postToFeed("community", "Suppressed at enqueue");
  expect(f.app.db.select().from(pushJob).all()).toHaveLength(0);
  expect((await report(2, null)).status).toBe(204);
  await postToFeed("community", "Suppressed at the claim");
  expect((await report(3, path)).status).toBe(204);
  await postToFeed("announcements", "Announcement stays eligible");
  await f.app.deliverPush(new Date(Date.now() + 10_000));
  expect(delivered).toHaveLength(1);
  const [announcement] = delivered;
  if (!announcement) throw new Error("Missing announcement alert");
  const lookup = chatLookup(announcement);
  expect((await f.app.request(lookup, { cookie })).status).toBe(200);
  expect((await report(4, "/c/direct-community/chat/announcements")).status).toBe(204);
  expect((await f.app.request(lookup, { cookie })).status).toBe(404);
  expect((await f.app.request(lookup + "&intent=open", { cookie })).status).toBe(200);
  expect((await report(5, null)).status).toBe(204);

  await postToFeed("community", "Queued before the recipient loses history");
  const recipient = f.member("alice");
  const memberFeed = and(eq(chatReadPosition.communityId, f.communityId), eq(chatReadPosition.memberId, recipient.id), eq(chatReadPosition.feed, "community"));
  const prior = f.app.db.select().from(chatReadPosition).where(memberFeed).get();
  f.app.db.insert(chatReadPosition).values({ communityId: f.communityId, memberId: recipient.id, feed: "community", historyFloor: 50_000, updatedAt: new Date() })
    .onConflictDoUpdate({ target: [chatReadPosition.communityId, chatReadPosition.memberId, chatReadPosition.feed], set: { historyFloor: 50_000 } }).run();
  await postToFeed("community", "Also hidden when submitted");
  expect(f.app.db.select().from(chatPushEvent).all()).toHaveLength(2);
  await f.app.deliverPush(new Date(Date.now() + 10_000));
  expect(delivered).toHaveLength(1);
  if (prior) f.app.db.update(chatReadPosition).set({ historyFloor: prior.historyFloor }).where(memberFeed).run();
  else f.app.db.delete(chatReadPosition).where(memberFeed).run();

  await postToFeed("community", "Queued before pause");
  expect((await timing(cookie, endpoint, { pauseHours: 1 })).status).toBe(200);
  await postToFeed("announcements", "No job while paused");
  expect((await timing(cookie, endpoint, { pauseHours: null })).status).toBe(200);
  expect((await f.app.request(lookup, { cookie })).status).toBe(404);
  await f.app.deliverPush(new Date(Date.now() + 10_000));
  expect(delivered).toHaveLength(1);
  expect(f.app.db.select().from(pushJob).all()).toHaveLength(0);
});

function timing(cookie: string, endpoint: string, change: object, timeZone = "America/Los_Angeles") {
  return write(cookie, `${devicePath}/timing`, { endpoint, timeZone, ...change });
}

function deviceStatus(cookie: string, endpoint: string, timeZone?: string) {
  return write(cookie, `${devicePath}/status`, { endpoint, timeZone }, "POST");
}

it("claims the weekly notification prompt once across sessions of the same member", async () => {
  const first = f.cookies.alice;
  const second = await f.app.signIn(f.email("alice"));
  const claim = (cookie: string, id = f.communityId) => write(cookie, `${prefs(id)}/prompt`, {}, "POST");
  expect((await claim(f.cookies.staff)).status).toBe(404);
  const competing = await Promise.all([claim(first), claim(second)]);
  expect(competing.map(({ status }) => status)).toEqual([200, 200]);
  expect(await Promise.all(competing.map((response) => response.text()))).toEqual(expect.arrayContaining(['{"show":true}', '{"show":false}']));
  expect(await (await claim(second)).json()).toEqual({ show: false });
  f.app.db.update(notificationPrompt).set({ claimedAt: new Date(Date.now() - 7 * 24 * 3_600_000) }).run();
  expect(await (await claim(second)).json()).toEqual({ show: true });
  await registerDevice(first);
  expect(await (await claim(second, f.otherCommunityId)).json()).toEqual({ show: false });
});

function queueTest(cookie = f.cookies.owner, memberId = f.member("alice").id) {
  return write(cookie, `${prefs()}/test`, { memberId }, "POST");
}

it("scopes reachability and one test cooldown across Chat, Meetup, and Check-in devices", async () => {
  const member = f.member("alice");
  const cookie = f.cookies.alice;
  const second = await f.app.signIn(f.email("alice"));
  const find = (id = f.communityId, viewer = f.cookies.owner) => f.app.request(`${prefs(id)}/reachability`, { cookie: viewer });
  const status = async (reachable: boolean) => {
    expect(await (await find()).json()).toEqual({ availability: "synthetic", members: reachable ? [{ id: member.id, name: "Alice" }] : [] });
  };
  const prior = f.app.db.select().from(community).where(eq(community.id, f.communityId)).get();
  if (!prior) throw new Error("Expected a community");
  const featureChoices = (next: Record<string, "off">) => f.app.db.update(community)
    .set({ featureSwitches: JSON.stringify(next) }).where(eq(community.id, f.communityId)).run();
  const checkIn = (enabled: boolean) => write(f.cookies.owner, `${prefs()}/check-ins`, { enabled, title: "Say hello", message: "How are you today?" });
  const audit = () => f.app.db.select().from(communityActivity).where(eq(communityActivity.communityId, f.communityId)).all();
  const before = audit();
  const device = browserSubscription();
  const checkInDevice = browserSubscription();
  const futureClock = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString().slice(11, 16);
  try {
    expect((await write(cookie, devicePath, { ...device, categories: { ...noNotificationCategories, communityChat: true, meetupChanges: true } })).status).toBe(200);
    expect((await write(second, devicePath, { ...checkInDevice, timeZone: "UTC", categories: noNotificationCategories,
      checkInTimes: [futureClock(4), futureClock(8)] })).status).toBe(200);
    expect((await checkIn(true)).status).toBe(200);
    await status(true);
    expect(await (await write(second, `${prefs()}/prompt`, {}, "POST")).json()).toEqual({ show: false });
    expect((await find(f.otherCommunityId)).status).toBe(404);
    expect(await (await find(f.otherCommunityId, f.cookies.other)).json()).toEqual({ availability: "synthetic", members: [
      { id: f.member("alice", f.otherCommunityId).id, name: "Alice elsewhere" },
    ] });

    expect((await write(cookie, `${prefs()}/preferences`, { chatMuted: true })).status).toBe(200);
    featureChoices({ meetups: "off" });
    await status(true);
    expect(await (await queueTest()).json()).toEqual({ status: "queued" });
    expect((await checkIn(false)).status).toBe(200);
    await status(false);
    await f.app.deliverPush();
    expect(delivered).toEqual([]);

    featureChoices({});
    await status(true);
    expect(await (await queueTest()).json()).toEqual({ status: "recent" });
    featureChoices({ meetups: "off" });
    await status(false);
    expect((await write(cookie, `${prefs()}/preferences`, { chatMuted: false })).status).toBe(200);
    await status(true);
    expect(await (await queueTest()).json()).toEqual({ status: "recent" });
    expect(audit()).toEqual(before);
  } finally {
    f.app.db.update(community).set({ featureSwitches: prior.featureSwitches }).where(eq(community.id, f.communityId)).run();
  }
});

it("scopes synthetic test reachability and deduplicates competing admin requests", async () => {
  const alice = f.member("alice");
  const path = `${prefs()}/reachability`;
  const send = (cookie: string, id = alice.id) => write(cookie, `${prefs()}/test`, { memberId: id }, "POST");
  const list = (cookie: string) => f.app.request(path, { cookie });
  expect((await list(f.cookies.staff)).status).toBe(404);
  expect((await list(f.cookies.bob)).status).toBe(404);
  expect((await send(f.cookies.owner, f.member("alice", f.otherCommunityId).id)).status).toBe(404);
  await registerDevice(f.cookies.alice);
  await registerDevice(await f.app.signIn(f.email("alice")));
  f.app.db.update(membership).set({ role: "admin" }).where(eq(membership.id, f.member("bob").id)).run();
  try {
    expect(await (await list(f.cookies.bob)).json()).toEqual({ availability: "synthetic", members: [{ id: alice.id, name: "Alice" }] });
    const responses = await Promise.all([send(f.cookies.owner), send(f.cookies.bob)]);
    expect(responses.map(({ status }) => status)).toEqual([200, 200]);
    expect(await Promise.all(responses.map((response) => response.text()))).toEqual(expect.arrayContaining(['{"status":"queued"}', '{"status":"recent"}']));
    await f.app.deliverPush();
    expect(delivered).toHaveLength(1);
    expect(await (await send(f.cookies.bob)).json()).toEqual({ status: "recent" });
  } finally {
    f.app.db.update(membership).set({ role: "member" }).where(eq(membership.id, f.member("bob").id)).run();
  }
});

it("retries the same synthetic test and lets only the targeted session display it once with current privacy", async () => {
  const cookie = f.cookies.alice;
  const other = await f.app.signIn(f.email("alice"));
  const { endpoint } = await registerDevice(cookie);
  expect(await (await queueTest()).json()).toEqual({ status: "queued" });
  const now = new Date();
  outcome = { status: 503 };
  await f.app.deliverPush(now);
  expect(delivered).toHaveLength(1);
  const [first] = delivered;
  if (!first) throw new Error("Expected a synthetic test");
  expect(first.device.endpoint).toBe(endpoint);
  expect(first.payload).toMatchObject({ kind: "test", timingRevision: 0 });
  outcome = { status: 201 };
  const retry = new Date(now.getTime() + 15_000);
  await Promise.all([f.app.deliverPush(retry), f.app.deliverPush(retry)]);
  expect(delivered.map(({ payload }) => payload)).toEqual([first.payload, first.payload]);
  const { deviceId, messageId, timingRevision } = first.payload;
  const path = `${devicePath}/${deviceId}/tests/${messageId}?timingRevision=${timingRevision}`;
  expect((await write(other, path, {}, "POST")).status).toBe(404);
  expect((await f.app.request(path, { cookie })).status).toBe(404);
  await write(f.cookies.owner, `${prefs()}/limit`, { limit: "private" });
  const displays = await Promise.all([write(cookie, path, {}, "POST"), write(cookie, path, {}, "POST")]);
  expect(displays.map(({ status }) => status).sort()).toEqual([200, 404]);
  const displayed = displays.find(({ ok }) => ok);
  expect(await displayed?.json()).toEqual({ title: "Folkstead", body: "New activity", path: "/c/direct-community/home" });
  expect((await f.app.request(path, { cookie })).status).toBe(200);
  expect((await timing(cookie, endpoint, { pauseHours: 1 })).status).toBe(200);
  expect((await timing(cookie, endpoint, { pauseHours: null })).status).toBe(200);
  expect((await f.app.request(path, { cookie })).status).toBe(404);
});

it.each(["muted", "paused", "quiet", "membership revoked", "signed out", "category off", "feature off", "admin demoted"])(
  "drops a queued synthetic test when the recipient or sender becomes ineligible (%s)", async (cause) => {
    const cookie = f.cookies.alice;
    const signIn = cause === "signed out" ? await f.app.signIn(f.email("alice")) : cookie;
    const device = await registerDevice(signIn);
    const alice = f.member("alice");
    const admin = f.member("bob");
    const current = f.app.db.select().from(community).where(eq(community.id, f.communityId)).get();
    if (!current) throw new Error("Expected a community");
    const role = (value: "admin" | "member") => f.app.db.update(membership).set({ role: value }).where(eq(membership.id, admin.id)).run();
    const list = () => f.app.request(`${prefs()}/reachability`, { cookie: f.cookies.owner });
    role("admin");
    try {
      expect(await (await queueTest(f.cookies.bob)).json()).toEqual({ status: "queued" });
      switch (cause) {
        case "muted":
          await write(cookie, `${prefs()}/preferences`, { muted: true });
          expect(await (await list()).json()).toMatchObject({ members: [] });
          await write(cookie, `${prefs()}/preferences`, { muted: false });
          break;
        case "paused":
          expect((await timing(signIn, device.endpoint, { pauseHours: 1 })).status).toBe(200);
          break;
        case "quiet":
          // The only minute outside this window is one hour in the future.
          const next = new Date(Date.now() + 3_600_000);
          const until = next.toISOString().slice(11, 16);
          const from = new Date(next.getTime() + 60_000).toISOString().slice(11, 16);
          expect((await timing(signIn, device.endpoint, { quietHours: { from, until } }, "UTC")).status).toBe(200);
          break;
        case "membership revoked":
          f.setStatus("alice", "revoked");
          break;
        case "signed out":
          expect((await write(signIn, "/api/auth/sign-out", {}, "POST")).status).toBe(200);
          break;
        case "category off":
          expect((await write(signIn, devicePath, { ...device, categories: { directMessages: false, quickInvites: false } })).status).toBe(200);
          break;
        case "feature off":
          f.app.db.update(community).set({ featureSwitches: JSON.stringify({ "direct-messages": "off" }) }).where(eq(community.id, current.id)).run();
          break;
        case "admin demoted":
          role("member");
          expect((await queueTest(f.cookies.bob)).status).toBe(404);
          break;
      }
      if (cause !== "muted" && cause !== "admin demoted") {
        const reachability = await list();
        expect(await reachability.json()).toEqual({ availability: "synthetic", members: [] });
      }
      await f.app.deliverPush();
      expect(delivered).toEqual([]);
      expect(f.app.db.select().from(pushJob).all()).toHaveLength(0);
      if (cause !== "membership revoked" && cause !== "admin demoted" && cause !== "muted") {
        expect(await (await queueTest()).json()).toEqual({ status: "unreachable" });
      }
    } finally {
      role("member");
      f.app.db.update(membership).set({ status: "active" }).where(eq(membership.id, alice.id)).run();
      f.app.db.update(community).set({ featureSwitches: current.featureSwitches }).where(eq(community.id, current.id)).run();
    }
  },
);

it("pauses only the current device and rejects references already sent before the pause", async () => {
  const cookie = f.cookies.alice;
  const other = await f.app.signIn(f.email("alice"));
  const { endpoint } = await registerDevice(cookie);
  const second = await registerDevice(other);
  const conversation = await f.between("bob", "alice");
  const first = await f.message(await f.send("bob", conversation, "Sent before pause"));
  await f.app.deliverPush();
  const prior = delivered.find(({ device }) => device.endpoint === endpoint);
  if (!prior) throw new Error("Expected a delivery before the pause");
  const lookup = `${devicePath}/${prior.payload.deviceId}/messages/${first.id}?timingRevision=0`;
  expect((await f.app.request(lookup, { cookie })).status).toBe(200);

  expect((await timing(other, endpoint, { pauseHours: 1 })).status).toBe(404);
  const pending = await f.message(await f.send("bob", conversation, "Queued before pause"));
  const requestTime = Date.now();
  const paused = await timing(cookie, endpoint, { pauseHours: 1 });
  expect(paused.status).toBe(200);
  const timingSaved = notificationTimingSchema.parse(await paused.json());
  expect(timingSaved.quietHours).toBeNull();
  const until = Date.parse(timingSaved.pausedUntil ?? "");
  expect(until).toBeGreaterThanOrEqual(requestTime + 3_600_000);
  expect(until).toBeLessThanOrEqual(Date.now() + 3_600_000);
  expect((await f.app.request(lookup, { cookie })).status).toBe(404);

  const secondCommunity = await f.between("bob", "alice", f.otherCommunityId);
  const during = await f.message(await f.send("bob", secondCommunity, "During pause in another community", {}, randomUUID(), f.otherCommunityId));
  expect(f.app.db.select().from(pushJob).where(eq(pushJob.messageId, during.id)).all()).toHaveLength(1);
  expect((await timing(cookie, endpoint, { pauseHours: null })).status).toBe(200);
  expect((await f.app.request(lookup, { cookie })).status).toBe(404);
  await f.app.deliverPush();
  expect(delivered.filter(({ payload }) => payload.messageId === pending.id || payload.messageId === during.id)
    .map(({ device }) => device.endpoint)).toEqual([second.endpoint, second.endpoint]);
});

it("drops a claimed alert when a pause starts while the synthetic provider is still working", async () => {
  const cookie = f.cookies.alice;
  const { endpoint } = await registerDevice(cookie);
  const conversation = await f.between("bob", "alice");
  const message = await f.message(await f.send("bob", conversation, "Claimed just before pausing"));
  const started = Promise.withResolvers<PushDelivery>();
  const result = Promise.withResolvers<PushResult>();
  interceptDelivery = (delivery) => {
    started.resolve(delivery);
    return result.promise;
  };
  const drain = f.app.deliverPush();
  try {
    const { payload } = await Promise.race([started.promise, drain.then(() => { throw new Error("No alert was claimed"); })]);
    expect(payload.messageId).toBe(message.id);
    expect((await timing(cookie, endpoint, { pauseHours: 1 })).status).toBe(200);
    expect((await f.app.request(`${devicePath}/${payload.deviceId}/messages/${payload.messageId}?timingRevision=${payload.timingRevision}`, { cookie })).status).toBe(404);
  } finally {
    interceptDelivery = undefined;
    result.resolve({ status: 503 });
    await drain;
  }
  expect(f.app.db.select().from(pushJob).where(eq(pushJob.messageId, message.id)).get()).toBeUndefined();
});

it("validates timing and keeps it across subscription replacement until device alerts are turned off", async () => {
  const cookie = f.cookies.alice;
  const { endpoint } = await registerDevice(cookie);
  const quietHours = { from: "22:00", until: "08:00" };
  for (const change of [{ quietHours: { from: "22:00", until: "22:00" } }, { quietHours: { ...quietHours, until: "24:00" } },
    { quietHours, pauseHours: 24 }, { pauseHours: 2 }, {}]) {
    expect((await timing(cookie, endpoint, change)).status).toBe(400);
  }
  expect((await timing(cookie, endpoint, { quietHours }, "+02:00")).status).toBe(400);
  expect((await timing(cookie, endpoint, { quietHours }, "Mars/Base")).status).toBe(400);
  expect((await timing(cookie, endpoint, { quietHours })).status).toBe(200);
  const requestTime = Date.now();
  const pause = notificationTimingSchema.parse(await (await timing(cookie, endpoint, { pauseHours: 24 })).json());
  const expiry = Date.parse(pause.pausedUntil ?? "");
  expect(expiry).toBeGreaterThanOrEqual(requestTime + 86_400_000);
  expect(expiry).toBeLessThanOrEqual(Date.now() + 86_400_000);

  const replacement = (await registerDevice(cookie)).endpoint;
  expect((await timing(cookie, endpoint, { quietHours: null })).status).toBe(404);
  expect(await (await deviceStatus(cookie, replacement)).json()).toEqual({ on: true, checkInTimes: null, timing: { quietHours, pausedUntil: pause.pausedUntil } });
  expect((await write(cookie, devicePath, { endpoint: replacement }, "DELETE")).status).toBe(200);
  const restored = (await registerDevice(cookie)).endpoint;
  expect(await (await deviceStatus(cookie, restored)).json()).toEqual({ on: true, checkInTimes: null, timing: { quietHours: null, pausedUntil: null } });
});

it("rechecks the device clock on a claim and lookup and discards retries due during quiet hours", async () => {
  const cookie = f.cookies.alice;
  const { endpoint } = await registerDevice(cookie);
  const conversation = await f.between("bob", "alice");
  // Anchor the clock near the test session so the sign-in remains valid across the simulated minute.
  const at = new Date();
  at.setUTCSeconds(50, 0);
  const quietFrom = new Date(at.getTime() + 10_000).toISOString().slice(11, 16);
  const quietUntil = new Date(at.getTime() + 70_000).toISOString().slice(11, 16);
  vi.setSystemTime(at);
  try {
    expect((await timing(cookie, endpoint, { quietHours: { from: quietFrom, until: quietUntil } }, "UTC")).status).toBe(200);
    outcome = { status: 503 };
    const retried = await f.message(await f.send("bob", conversation, "Retry due after quiet hours start"));
    await f.app.deliverPush(at);
    const prior = delivered[0];
    if (!prior) throw new Error("Expected a delivery attempt before quiet hours");
    const lookup = `${devicePath}/${prior.payload.deviceId}/messages/${retried.id}?timingRevision=${prior.payload.timingRevision}`;
    expect((await f.app.request(lookup, { cookie })).status).toBe(200);

    const queued = await f.message(await f.send("bob", conversation, "Queued before quiet hours start"));
    const start = new Date(at.getTime() + 10_000);
    vi.setSystemTime(start);
    expect((await f.app.request(lookup, { cookie })).status).toBe(404);
    const during = await f.message(await f.send("bob", conversation, "Sent during quiet hours"));
    expect(f.app.db.select().from(pushJob).where(eq(pushJob.messageId, during.id)).get()).toBeUndefined();
    await f.app.deliverPush(start);
    expect(f.app.db.select().from(pushJob).where(eq(pushJob.messageId, queued.id)).get()).toBeUndefined();

    outcome = { status: 201 };
    const end = new Date(at.getTime() + 70_000);
    vi.setSystemTime(end);
    const after = await f.message(await f.send("bob", conversation, "Sent after quiet hours"));
    await f.app.deliverPush(end);
    expect(delivered.map(({ payload }) => payload.messageId)).toEqual([retried.id, after.id]);
  } finally {
    vi.useRealTimers();
  }
});

it("uses a changed device time zone for the existing quiet-hours schedule", async () => {
  const cookie = f.cookies.alice;
  const { endpoint } = await registerDevice(cookie);
  const conversation = await f.between("bob", "alice");
  const at = new Date();
  const local = (offset: number) => new Date(at.getTime() + offset * 60_000).toISOString().slice(11, 16);
  // Kathmandu is UTC+05:45 year-round. The chosen schedule is open in UTC and quiet in Kathmandu.
  vi.setSystemTime(at);
  try {
    const quietHours = { from: local(344), until: local(346) };
    expect((await timing(cookie, endpoint, { quietHours }, "UTC")).status).toBe(200);
    const sent = await f.message(await f.send("bob", conversation, "Sent before travel"));
    await f.app.deliverPush(at);
    const prior = delivered[0];
    if (!prior) throw new Error("Expected a delivery before changing the time zone");
    const lookup = `${devicePath}/${prior.payload.deviceId}/messages/${sent.id}?timingRevision=${prior.payload.timingRevision}`;
    expect((await f.app.request(lookup, { cookie })).status).toBe(200);
    expect((await f.app.request(`${lookup}&timeZone=Asia%2FKathmandu`, { cookie })).status).toBe(404);
    expect(await (await deviceStatus(cookie, endpoint, "Asia/Kathmandu")).json()).toEqual({ on: true, checkInTimes: null, timing: { quietHours, pausedUntil: null } });
    const skipped = await f.message(await f.send("bob", conversation, "Sent after settling in"));
    expect(f.app.db.select().from(pushJob).where(eq(pushJob.messageId, skipped.id)).get()).toBeUndefined();
  } finally {
    vi.useRealTimers();
  }
});

it("keeps device timing unavailable when Web Push is off", async () => {
  const app = await openTestApp();
  try {
    const email = "push-off@example.test";
    await app.register(email);
    const cookie = await app.signIn(email);
    const settings = await app.request("/api/notifications", { cookie });
    expect(await settings.json()).toMatchObject({ deviceAlerts: "unavailable" });
    expect((await app.request(`${devicePath}/timing`, { method: "PUT", cookie, json: {
      endpoint: browserSubscription().endpoint, timeZone: "UTC", pauseHours: 1,
    } })).status).toBe(404);
  } finally {
    await app.close();
  }
});

it("publishes Daily Tip and Daily Roundup without queuing push for a registered member", async () => {
  const categories = { ...noNotificationCategories, communityChat: true, announcements: true, reactions: true };
  expect((await write(f.cookies.alice, devicePath, { ...browserSubscription(), categories })).status).toBe(200);
  const base = `/api/communities/${f.communityId}`;
  const feature = base + "/features/daily-tip";
  const roundup = base + "/features/daily-roundup";
  expect((await write(f.cookies.owner, feature, { mode: "on", expectedMode: "off" }, "PATCH")).status).toBe(200);
  expect((await write(f.cookies.owner, roundup, { mode: "on", expectedMode: "off" }, "PATCH")).status).toBe(200);
  try {
    f.app.publishDueScheduledPosts(new Date("2040-01-15T12:00:00Z"));
    const feed = await f.app.request(base + "/chat/community/messages", { cookie: f.cookies.alice });
    expect(feed.status).toBe(200);
    const kinds = chatPageSchema.parse(await feed.json()).items.map(({ notice }) => notice?.kind);
    expect(kinds).toContain("daily-tip");
    expect(kinds).toContain("daily-roundup");
    expect(f.app.db.select().from(pushJob).all()).toEqual([]);
    await f.app.deliverPush();
    expect(delivered).toEqual([]);
  } finally {
    await write(f.cookies.owner, feature, { mode: "off", expectedMode: "on" }, "PATCH");
    await write(f.cookies.owner, roundup, { mode: "off", expectedMode: "on" }, "PATCH");
  }
});

it("binds the registration to one session and clears it on sign-out", async () => {
  const path = "/api/notifications/device";
  const subscription = browserSubscription();
  const cookie = await f.app.signIn(f.email("alice"));
  const register = (session: string, endpoint = subscription.endpoint) => f.app.request(path, {
    method: "PUT", cookie: session, json: { ...subscription, endpoint },
  });
  const status = (session: string) => f.app.request(`${path}/status`, { cookie: session, json: { endpoint: subscription.endpoint } });
  for (const endpoint of [
    "https://updates.push.services.mozilla.com.example.test/wpush/v2/no",
    "https://updates.push.services.mozilla.com@127.0.0.1/wpush/v2/no",
    "https://updates.push.services.mozilla.com:444/wpush/v2/no",
    "http://updates.push.services.mozilla.com/wpush/v2/no",
    "https://updates.push.services.mozilla.com/redirect",
  ]) expect((await register(cookie, endpoint)).status).toBe(400);
  expect((await f.app.request(path, { method: "PUT", cookie, json: subscription, headers: { origin: "https://example.test" } })).status).toBe(403);
  expect((await register(cookie)).status).toBe(200);
  expect(await (await status(cookie)).json()).toMatchObject({ on: true });
  expect(await (await status(f.cookies.alice)).json()).toMatchObject({ on: false });
  expect((await register(f.cookies.bob)).status).toBe(409);
  expect((await f.app.request("/api/auth/sign-out", { method: "POST", cookie })).status).toBe(200);
  expect((await register(f.cookies.bob)).status).toBe(200);
});

it("delivers for admitted email-free accounts and retires their device on sign-out", async () => {
  const cookie = await f.app.signIn(f.email("alice"));
  const conversation = await f.between("bob", "alice");
  const alice = f.member("alice").accountId;
  const accounts = (["alice", "bob"] as const).map((name) => ({ id: f.member(name).accountId, email: f.email(name) }));
  try {
    for (const { id } of accounts) {
      f.app.db.update(user).set({ email: placeholderEmail(id), emailFree: true, emailVerified: false }).where(eq(user.id, id)).run();
    }
    const { endpoint } = await registerDevice(cookie);
    const status = () => write(cookie, "/api/notifications/device/status", { endpoint }, "POST");
    expect(await (await status()).json()).toEqual({ on: true, checkInTimes: null, timing: { quietHours: null, pausedUntil: null } });
    const message = await f.message(await f.send("bob", conversation, "An email-free sender"));
    await f.app.deliverPush();
    expect(delivered.map(({ payload }) => payload.messageId)).toEqual([message.id]);

    for (const state of ["staged", "suspended"] as const) {
      f.app.db.update(user).set({ status: state }).where(eq(user.id, alice)).run();
      expect((await status()).status).toBe(401);
    }
    f.app.db.update(user).set({ status: "active" }).where(eq(user.id, alice)).run();
    await f.message(await f.send("bob", conversation, "Queued before sign-out"));
    expect((await f.app.request("/api/auth/sign-out", { method: "POST", cookie })).status).toBe(200);
    expect((await status()).status).toBe(401);
    expect(f.app.db.select().from(pushDevice).where(eq(pushDevice.endpoint, endpoint)).get()).toBeUndefined();
    await f.app.deliverPush();
    expect(delivered.map(({ payload }) => payload.messageId)).toEqual([message.id]);
  } finally {
    for (const { id, email } of accounts) {
      f.app.db.update(user).set({ status: "active", email, emailFree: false, emailVerified: true }).where(eq(user.id, id)).run();
    }
  }
});

it("replaces a browser endpoint and its queued jobs within the same session", async () => {
  const cookie = f.cookies.alice;
  const prior = await registerDevice(cookie);
  const id = await f.between("bob", "alice");
  await f.message(await f.send("bob", id, "Queued for the original endpoint"));
  const next = await registerDevice(cookie);
  expect(f.app.db.select({ endpoint: pushDevice.endpoint }).from(pushDevice).all()).toEqual([{ endpoint: next.endpoint }]);
  const status = (endpoint: string) => write(cookie, "/api/notifications/device/status", { endpoint }, "POST");
  expect(await (await status(prior.endpoint)).json()).toEqual({ on: false });
  expect(await (await status(next.endpoint)).json()).toMatchObject({ on: true });
  const replacement = await f.message(await f.send("bob", id, "Queued for the replacement endpoint"));
  await f.app.deliverPush();
  expect(delivered.map(({ device, payload }) => [device.endpoint, payload.messageId])).toEqual([[next.endpoint, replacement.id]]);
});

it("queues a direct message once for each opted-in recipient device using only references", async () => {
  const cookies = [f.cookies.dave, await f.app.signIn(f.email("dave")), f.cookies.carol];
  for (const cookie of cookies) expect((await f.app.request("/api/notifications/device", { method: "PUT", cookie, json: browserSubscription() })).status).toBe(200);
  const id = await f.between("bob", "dave");
  const operation = randomUUID();
  const send = () => f.send("bob", id, "Preview text kept in the message", {}, operation);
  const message = await f.message(await send());
  expect((await send()).ok).toBe(true);
  const jobs = f.app.db.select().from(pushJob).all().filter((job) => job.messageId === message.id);
  expect(jobs).toHaveLength(2);
  expect(jobs.every((job) => job.recipientId === f.member("dave").id && job.actorId === f.member("bob").id && job.communityId === f.communityId)).toBe(true);
  expect(JSON.stringify(jobs)).not.toContain("Preview text");
});

it("sends only references and resolves current wording for the authenticated receiving session", async () => {
  await registerDevice(f.cookies.alice);
  const id = await f.between("bob", "alice");
  const conversationPath = `/c/direct-community/chat/messages/${id}`;
  const lookupPath = (index: number, expectedMessageId: string) => {
    const delivery = delivered[index];
    if (!delivery) throw new Error("Expected a delivered push");
    expect(Object.keys(delivery.payload).sort()).toEqual(["deviceId", "messageId", "tag", "timingRevision"]);
    expect(delivery.payload).toMatchObject({ messageId: expectedMessageId, tag: delivery.id });
    return `/api/notifications/device/${delivery.payload.deviceId}/messages/${delivery.payload.messageId}`;
  };
  async function wording(path: string) {
    const response = await f.app.request(path, { cookie: f.cookies.alice });
    expect(response.status).toBe(200);
    const alert: unknown = await response.json();
    return alert;
  }
  const full = await f.message(await f.send("bob", id, "Old preview"));
  await f.app.deliverPush();
  expect((await write(f.cookies.bob, `${messagePath(id)}/${full.id}`, { body: "**Current preview**", expectedVersion: 1, operationKey: randomUUID() }, "PATCH")).status).toBe(200);
  expect(await wording(lookupPath(0, full.id))).toEqual({ path: conversationPath, title: "Direct community", body: "Bob: Current preview" });

  const names = await f.message(await f.send("bob", id, "Only the name may appear"));
  await f.app.deliverPush();
  expect((await write(f.cookies.owner, `${prefs()}/limit`, { limit: "names" })).status).toBe(200);
  const preference = await f.app.request(`${prefs()}/preferences`, { cookie: f.cookies.alice });
  expect(await preference.json()).toEqual({ detail: "full", limit: "names", muted: false, chatMuted: false, announcementsMuted: false });
  expect(await wording(lookupPath(1, names.id))).toEqual({ path: conversationPath, title: "Direct community", body: "New message from Bob" });

  const privateMessage = await f.message(await f.send("bob", id, "Private on all devices"));
  await f.app.deliverPush();
  expect((await write(f.cookies.alice, `${prefs()}/preferences`, { detail: "private" })).status).toBe(200);
  const path = lookupPath(2, privateMessage.id);
  expect(await wording(path)).toEqual({ path: conversationPath, title: "Folkstead", body: "New activity" });
  expect((await f.app.request(path, { cookie: await f.app.signIn(f.email("alice")) })).status).toBe(404);
  expect((await f.app.request(path, { cookie: f.cookies.bob })).status).toBe(404);
  expect((await f.app.request(path)).status).toBe(401);
  f.setStatus("alice", "suspended");
  try { expect((await f.app.request(path, { cookie: f.cookies.alice })).status).toBe(404); }
  finally { f.setStatus("alice", "active"); }
});

it("discards both newly muted messages and messages muted after they were queued", async () => {
  await registerDevice(f.cookies.alice);
  const id = await f.between("bob", "alice");
  const mute = `${f.base()}/${id}/mute`;
  await f.message(await f.send("bob", id, "Queued before conversation mute"));
  expect((await f.app.request(mute, { cookie: f.cookies.alice, method: "PUT" })).status).toBe(200);
  try {
    const muted = await f.message(await f.send("bob", id, "Already conversation-muted"));
    expect(f.app.db.select().from(pushJob).where(eq(pushJob.messageId, muted.id)).all()).toEqual([]);
    await f.app.deliverPush();
    expect(delivered).toEqual([]);
    expect(f.app.db.select().from(pushJob).all()).toEqual([]);
  } finally { await f.app.request(mute, { cookie: f.cookies.alice, method: "DELETE" }); }

  await f.message(await f.send("bob", id, "Queued before community mute"));
  await write(f.cookies.alice, `${prefs()}/preferences`, { muted: true });
  const muted = await f.message(await f.send("bob", id, "Already community-muted"));
  expect(f.app.db.select().from(pushJob).where(eq(pushJob.messageId, muted.id)).all()).toEqual([]);
  const other = await f.between("bob", "alice", f.otherCommunityId);
  const elsewhere = await f.message(await f.send("bob", other, "Still heard here", {}, undefined, f.otherCommunityId));
  await f.app.deliverPush();
  expect(delivered.map(({ payload }) => payload.messageId)).toEqual([elsewhere.id]);
});

it("drops jobs after either participant blocks, loses access, or removes the message", async () => {
  await registerDevice(f.cookies.alice);
  const id = await f.between("bob", "alice");
  const block = `${f.base()}/${id}/block`;
  for (const cookie of [f.cookies.alice, f.cookies.bob]) {
    await f.message(await f.send("bob", id, "Queued before block"));
    expect((await f.app.request(block, { cookie, method: "PUT" })).status).toBe(200);
    try { await f.app.deliverPush(); }
    finally { await f.app.request(block, { cookie, method: "DELETE" }); }
  }
  for (const name of ["alice", "bob"] as const) {
    await f.message(await f.send("bob", id, "Queued before suspension"));
    f.setStatus(name, "suspended");
    try { await f.app.deliverPush(); }
    finally { f.setStatus(name, "active"); }
  }
  const removed = await f.message(await f.send("bob", id, "Queued before removal"));
  expect((await write(f.cookies.bob, `${messagePath(id)}/${removed.id}`, { expectedVersion: 1, operationKey: randomUUID() }, "DELETE")).status).toBe(200);
  expect(f.app.db.select().from(directMessage).where(eq(directMessage.id, removed.id)).get()?.removedAt).toBeInstanceOf(Date);
  await f.app.deliverPush();
  expect(delivered).toEqual([]);
  expect(f.app.db.select().from(pushJob).all()).toEqual([]);
});

it("discards a focused device independently at enqueue and at delivery", async () => {
  const cookie = f.cookies.alice;
  const second = await f.app.signIn(f.email("alice"));
  const { endpoint } = await registerDevice(cookie);
  const other = (await registerDevice(second)).endpoint;
  const id = await f.between("bob", "alice");
  const path = `/c/direct-community/chat/messages/${id}`;
  const report = (cookie: string, endpoint: string, revision: number, path: string | null) =>
    write(cookie, "/api/notifications/device/focus", { endpoint, tabId, revision, path }, "POST");
  const tabId = randomUUID();
  expect((await report(cookie, endpoint, 2, path)).status).toBe(204);
  expect((await report(cookie, endpoint, 1, null)).status).toBe(204);
  await f.message(await f.send("bob", id, "One device is already here"));
  expect(f.app.db.select().from(pushJob).all()).toHaveLength(1);
  expect((await report(second, other, 1, path)).status).toBe(204);
  await f.app.deliverPush();
  expect(delivered).toEqual([]);
  expect(f.app.db.select().from(pushJob).all()).toEqual([]);
});

it("discards a job when the owner turns Direct Messages off before delivery", async () => {
  await registerDevice(f.cookies.alice);
  const id = await f.between("bob", "alice");
  await f.message(await f.send("bob", id, "Queued before the switch changed"));
  const setting = `/api/communities/${f.communityId}/features/direct-messages`;
  expect((await write(f.cookies.owner, setting, { mode: "off", expectedMode: "on" }, "PATCH")).status).toBe(200);
  try { await f.app.deliverPush(); }
  finally { expect((await write(f.cookies.owner, setting, { mode: "on", expectedMode: "off" }, "PATCH")).status).toBe(200); }
  expect(delivered).toEqual([]);
  expect(f.app.db.select().from(pushJob).all()).toEqual([]);
});

it("prunes expired sessions and suspended accounts before attempting delivery", async () => {
  const expired = await f.app.signIn(f.email("alice"));
  await registerDevice(expired);
  await registerDevice(f.cookies.carol);
  const id = await f.between("bob", "alice");
  const another = await f.between("bob", "carol");
  await f.message(await f.send("bob", id, "Queued before expiry"));
  await f.message(await f.send("bob", another, "Queued before account suspension"));
  const aliceDevice = f.app.db.select().from(pushDevice).where(eq(pushDevice.accountId, f.member("alice").accountId)).get();
  if (!aliceDevice) throw new Error("Expected a device for the session being expired");
  f.app.db.update(session).set({ expiresAt: new Date(0) }).where(eq(session.id, aliceDevice.sessionId)).run();
  const carol = eq(user.id, f.member("carol").accountId);
  f.app.db.update(user).set({ status: "suspended" }).where(carol).run();
  try { await f.app.deliverPush(); }
  finally { f.app.db.update(user).set({ status: "active" }).where(carol).run(); }
  expect(delivered).toEqual([]);
  expect(f.app.db.select().from(pushDevice).all()).toEqual([]);
  expect(f.app.db.select().from(pushJob).all()).toEqual([]);
});

it("persists its identity and retries a job up to four times with one notification tag", async () => {
  await registerDevice(f.cookies.alice);
  const id = await f.between("bob", "alice");
  await f.message(await f.send("bob", id, "Retry this"));
  const key = () => f.app.request("/api/notifications/key", { cookie: f.cookies.alice }).then((response) => response.json());
  const identity: unknown = await key();
  const now = Date.now();
  outcome = { status: 503, retryAfter: "20" };
  await f.app.deliverPush(new Date(now));
  await f.app.deliverPush(new Date(now + 19_999));
  expect(delivered).toHaveLength(1);
  await f.app.restart();
  expect(await key()).toEqual(identity);
  for (const delay of [20_000, 50_000, 110_000, 230_000]) await f.app.deliverPush(new Date(now + delay));
  expect(delivered).toHaveLength(4);
  expect(new Set(delivered.map(({ payload }) => payload.tag)).size).toBe(1);
  expect(f.app.db.select().from(pushJob).all()).toEqual([]);
});

it("commits the claim before calling the provider and retries a synchronous failure", async () => {
  await registerDevice(f.cookies.alice);
  const conversation = await f.between("bob", "alice");
  await f.message(await f.send("bob", conversation, "Commit before dispatch"));
  const now = Date.now();
  await f.app.deliverPush(new Date(now));
  expect(dispatchState).toEqual([{ inTransaction: false, attempts: 1 }]);

  await f.message(await f.send("bob", conversation, "Retry after synchronous failure"));
  failSynchronously = true;
  const retryFrom = Date.now();
  await f.app.deliverPush(new Date(retryFrom));
  expect(f.app.db.select({ attempts: pushJob.attempts }).from(pushJob).all()).toEqual([{ attempts: 1 }]);
  failSynchronously = false;
  await f.app.deliverPush(new Date(retryFrom + 15_000));
  expect(dispatchState).toEqual([{ inTransaction: false, attempts: 1 }, { inTransaction: false, attempts: 1 }, { inTransaction: false, attempts: 2 }]);
  expect(f.app.db.select().from(pushJob).all()).toEqual([]);
});

it("expires old jobs and removes a device when the provider says it is gone", async () => {
  await registerDevice(f.cookies.alice);
  const id = await f.between("bob", "alice");
  await f.message(await f.send("bob", id, "Expired before restore"));
  await f.app.deliverPush(new Date(Date.now() + 3_600_001));
  expect(delivered).toEqual([]);
  expect(f.app.db.select().from(pushJob).all()).toEqual([]);
  await f.message(await f.send("bob", id, "Provider has removed the endpoint"));
  outcome = { status: 410 };
  await f.app.deliverPush();
  expect(delivered).toHaveLength(1);
  expect(f.app.db.select().from(pushDevice).all()).toEqual([]);
  expect(f.app.db.select().from(pushJob).all()).toEqual([]);
});

it("queues quick-invite events for opted-in devices and resolves only current, privacy-safe wording", async () => {
  const browser = "/api/notifications/device";
  const ownerDevice = browserSubscription();
  const interestedDevice = browserSubscription();
  await registerDevice(f.cookies.carol); // An existing direct-message device has no quick-invite opt-in.
  const categories = { directMessages: false, quickInvites: true };
  expect((await write(f.cookies.owner, browser, { ...ownerDevice, categories })).status).toBe(200);
  expect((await write(f.cookies.alice, browser, { ...interestedDevice, categories })).status).toBe(200);
  const base = `/api/communities/${f.communityId}/meetups/quick-invites`;
  const fields = { title: "Meet at the station", startAt: new Date(Date.now() + 3_600_000).toISOString(), mode: "online", place: "", address: "" };
  const create = { cookie: f.cookies.owner, headers: { "idempotency-key": randomUUID() }, json: fields };
  const posted = await f.app.request(base, create);
  expect(posted.status).toBe(201);
  const invite = quickInviteSchema.parse(await posted.json());
  expect((await f.app.request(base, create)).status).toBe(201);
  const path = base + "/" + invite.id;
  const eventLookup = (index: number) => {
    const payload = delivered[index]?.payload;
    if (!payload) throw new Error("Expected a quick invite alert");
    expect(payload.kind).toBe("quick-invite");
    expect(JSON.stringify(payload)).not.toContain(fields.title);
    return `${browser}/${payload.deviceId}/quick-invites/${payload.messageId}?timingRevision=${payload.timingRevision}`;
  };
  await f.app.deliverPush();
  expect(delivered.map(({ device }) => device.endpoint)).toEqual([interestedDevice.endpoint]);
  const lookup = eventLookup(0);
  expect((await f.app.request(lookup, { cookie: f.cookies.owner })).status).toBe(404);
  expect(await (await f.app.request(lookup, { cookie: f.cookies.alice })).json()).toMatchObject({
    path: `/c/direct-community/meetups/quick-invites/${invite.id}`, body: "Owner posted a quick invite · " + fields.title,
  });

  expect((await write(f.cookies.alice, `/api/communities/${f.communityId}/attendance-sharing/me`, { shown: false, expectedShown: true })).status).toBe(200);
  async function interest(interested: boolean) {
    return f.app.request(path + "/interest", { cookie: f.cookies.alice, headers: { "idempotency-key": randomUUID() },
      method: "PUT", json: { expectedVersion: 1, interested } });
  }
  expect((await interest(true)).status).toBe(200);
  await f.app.deliverPush();
  const interestLookup = eventLookup(1);
  expect(await (await f.app.request(interestLookup, { cookie: f.cookies.owner })).json()).toMatchObject({
    body: "A member is interested in your quick invite · " + fields.title,
  });
  expect((await interest(false)).status).toBe(200);
  expect((await f.app.request(interestLookup, { cookie: f.cookies.owner })).status).toBe(404);
  await f.app.deliverPush();
  expect(await (await f.app.request(eventLookup(2), { cookie: f.cookies.owner })).json()).toMatchObject({
    body: "A member withdrew interest in your quick invite · " + fields.title,
  });

  expect((await interest(true)).status).toBe(200);
  await f.app.deliverPush();
  const edit = { ...fields, title: "Meet online", expectedVersion: 1 };
  expect((await f.app.request(path, { cookie: f.cookies.owner, method: "PATCH", headers: { "idempotency-key": randomUUID() }, json: edit })).status).toBe(200);
  expect((await f.app.request(path + "/cancel", { cookie: f.cookies.owner, headers: { "idempotency-key": randomUUID() }, json: { expectedVersion: 2 } })).status).toBe(200);
  await f.app.deliverPush();
  expect(delivered).toHaveLength(5);
  const cancelLookup = eventLookup(4);
  expect(await (await f.app.request(cancelLookup, { cookie: f.cookies.alice })).json()).toMatchObject({
    body: "Owner cancelled a quick invite · Meet online",
  });
  expect((await f.app.request(lookup, { cookie: f.cookies.alice })).status).toBe(404);
  expect((await write(f.cookies.alice, prefs() + "/preferences", { muted: true })).status).toBe(200);
  expect((await f.app.request(cancelLookup, { cookie: f.cookies.alice })).status).toBe(404);
});

it("discards Quick Invite alerts at enqueue and claim, and rechecks device timing before showing a delivered alert", async () => {
  const browser = "/api/notifications/device";
  const cookie = f.cookies.alice;
  const subscription = browserSubscription();
  const endpoint = subscription.endpoint;
  const timeZone = "UTC";
  expect((await write(cookie, browser, { ...subscription, timeZone, categories: { directMessages: false, quickInvites: true } })).status).toBe(200);
  const timingPath = browser + "/timing";
  const setTiming = async (timing: object) => {
    expect((await write(cookie, timingPath, { endpoint, timeZone, ...timing })).status).toBe(200);
  };
  const now = Date.now();
  const clock = (minutes: number) => new Date(now + minutes * 60_000).toISOString().slice(11, 16);
  const post = async (title: string) => {
    const response = await f.app.request(`/api/communities/${f.communityId}/meetups/quick-invites`, {
      cookie: f.cookies.owner, headers: { "idempotency-key": randomUUID() },
      json: { title, startAt: new Date(now + 3_600_000).toISOString(), mode: "online", place: "", address: "" },
    });
    expect(response.status).toBe(201);
  };
  const jobs = () => f.app.db.select().from(pushJob).where(eq(pushJob.category, "quick-invite")).all();

  await setTiming({ pauseHours: 1 });
  await post("Posted while paused");
  expect(jobs()).toHaveLength(0);
  await setTiming({ pauseHours: null });
  await setTiming({ quietHours: { from: clock(-15), until: clock(15) } });
  await post("Posted during quiet hours");
  expect(jobs()).toHaveLength(0);
  await setTiming({ quietHours: { from: clock(10), until: clock(40) } });

  await post("Queued before quiet hours");
  expect(jobs()).toHaveLength(1);
  await f.app.deliverPush(new Date(now + 15 * 60_000));
  expect(jobs()).toHaveLength(0);
  expect(delivered).toHaveLength(0);
  await setTiming({ quietHours: null });

  await f.message(await f.send("bob", await f.between("bob", "alice"), "Quick Invites are on by themselves"));
  await post("Authorized Quick Invite");
  await f.app.deliverPush();
  const payload = delivered[0]?.payload;
  if (!payload) throw new Error("Expected one Quick Invite alert");
  expect(delivered).toHaveLength(1);
  expect(payload.kind).toBe("quick-invite");
  expect(payload.timingRevision).toBeGreaterThan(0);
  const path = `${browser}/${payload.deviceId}/quick-invites/${payload.messageId}`;
  const lookup = (revision: number, session = cookie) => f.app.request(`${path}?timingRevision=${revision}&timeZone=UTC`, { cookie: session });
  expect((await lookup(payload.timingRevision)).status).toBe(200);
  expect((await f.app.request(path, { cookie })).status).toBe(404);
  expect((await lookup(payload.timingRevision, await f.app.signIn(f.email("alice")))).status).toBe(404);
  await setTiming({ pauseHours: 1 });
  expect((await lookup(payload.timingRevision + 1)).status).toBe(404);
  await setTiming({ pauseHours: null });
  expect((await lookup(payload.timingRevision)).status).toBe(404);
  expect((await lookup(payload.timingRevision + 2)).status).toBe(200);
  // A worker traveling to a different time zone checks its local quiet hours before the next status refresh.
  await setTiming({ quietHours: { from: clock(345), until: clock(375) } });
  expect((await lookup(payload.timingRevision + 3)).status).toBe(200);
  const localQuiet = `${path}?timingRevision=${payload.timingRevision + 3}&timeZone=Etc%2FGMT-6`;
  expect((await f.app.request(localQuiet, { cookie })).status).toBe(404);
});
