import { createECDH, randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { isNotificationId } from "#contracts/notification-path";
import { openDirectFixture } from "../testing/direct-messages.js";
import type { DirectFixture } from "../testing/direct-messages.js";
import { dailyCheckIn, dailyCheckInOccurrence, pushDevice } from "../db/schema/notifications.js";
import type { PushDelivery } from "./push-provider.js";

let f: DirectFixture;
const delivered: PushDelivery[] = [];
let status = 201;

beforeAll(async () => {
  f = await openDirectFixture("check-in", { push: (delivery) => {
    delivered.push(delivery);
    return Promise.resolve({ status });
  } });
});
afterAll(async () => { await f?.close(); });
beforeEach(() => {
  f.app.db.delete(pushDevice).run();
  f.app.db.delete(dailyCheckIn).run();
  f.app.db.delete(dailyCheckInOccurrence).run();
  delivered.length = 0;
  status = 201;
});
afterEach(() => vi.useRealTimers());

const checkIn = { enabled: true, title: "Time to catch up", message: "Take a moment for your community." };
const devicePath = "/api/notifications/device";
function settings(id = f.communityId) { return `/api/communities/${id}/notifications/check-ins`; }
function put(path: string, cookie: string, json: object) { return f.app.request(path, { method: "PUT", cookie, json }); }

function subscription(timeZone = "America/Los_Angeles", checkInTimes = ["01:30", "18:30"], optedIn = true) {
  return {
    endpoint: `https://updates.push.services.mozilla.com/wpush/v2/${randomBytes(24).toString("base64url")}`,
    keys: { p256dh: createECDH("prime256v1").generateKeys().toString("base64url"), auth: randomBytes(16).toString("base64url") },
    timeZone, categories: { directMessages: false, quickInvites: false }, ...(optedIn ? { checkInTimes } : {}),
  };
}

it("lets only the owner enable private community wording and validates two device times", async () => {
  expect((await f.app.request(settings(), { cookie: f.cookies.alice })).status).toBe(404);
  expect((await put(settings(), f.cookies.alice, checkIn)).status).toBe(404);
  expect((await put(settings(), f.cookies.owner, { ...checkIn, title: " " })).status).toBe(400);
  expect((await put(settings(), f.cookies.owner, checkIn)).status).toBe(200);
  expect(await (await f.app.request(settings(f.otherCommunityId), { cookie: f.cookies.other })).json()).toMatchObject({ enabled: false });
  expect((await put(devicePath, f.cookies.alice, subscription("UTC", ["08:30", "08:30"]))).status).toBe(400);
  expect((await put(devicePath, f.cookies.alice, subscription("UTC", ["8:30", "18:30"]))).status).toBe(400);
});

it("retries one occurrence, survives an API restart and fall-back hour, and stays scoped", async () => {
  vi.setSystemTime(new Date("2026-11-01T08:00:00Z"));
  expect((await put(settings(), f.cookies.owner, checkIn)).status).toBe(200);
  const opted = subscription();
  expect((await put(devicePath, f.cookies.alice, opted)).status).toBe(200);
  const second = await f.app.signIn(f.email("alice"));
  expect((await put(devicePath, second, subscription("UTC", [], false))).status).toBe(200);
  expect((await put(devicePath, f.cookies.bob, subscription())).status).toBe(200);
  f.setStatus("bob", "suspended");
  try {
    status = 503;
    await f.app.deliverPush(new Date("2026-11-01T08:30:00Z"));
    expect(delivered.map(({ device }) => device.endpoint)).toEqual([opted.endpoint]);
    status = 201;
    await f.app.restart();
    await f.app.deliverPush(new Date("2026-11-01T08:30:16Z"));
    await f.app.deliverPush(new Date("2026-11-01T09:30:00Z"));
    expect(delivered).toHaveLength(2);
    expect(delivered[1]?.payload).toEqual(delivered[0]?.payload);
    const notice = delivered[0];
    if (!notice) throw new Error("Expected a check-in");
    const { deviceId, messageId, tag, ...rest } = notice.payload;
    expect([deviceId, messageId, tag].every(isNotificationId)).toBe(true);
    expect(rest).toEqual({ timingRevision: 0, kind: "daily-check-in" });
  } finally {
    f.setStatus("bob", "active");
  }
});

it("counts a spring-forward slot at the first valid minute and keeps both slots across travel and endpoint replacement", async () => {
  vi.setSystemTime(new Date("2026-03-08T09:50:00Z"));
  expect((await put(settings(), f.cookies.owner, checkIn)).status).toBe(200);
  const opted = subscription("America/Los_Angeles", ["02:30", "18:30"]);
  expect((await put(devicePath, f.cookies.alice, opted)).status).toBe(200);
  await f.app.deliverPush(new Date("2026-03-08T09:59:59Z"));
  expect(delivered).toHaveLength(0);
  await f.app.deliverPush(new Date("2026-03-08T10:00:00Z"));
  expect(delivered).toHaveLength(1);
  vi.setSystemTime(new Date("2026-03-08T10:05:00Z"));
  const replacement = subscription("Pacific/Honolulu", ["02:30", "18:30"]);
  expect((await put(devicePath, f.cookies.alice, replacement)).status).toBe(200);
  await f.app.deliverPush(new Date("2026-03-08T12:30:00Z"));
  expect(delivered).toHaveLength(1);
  await f.app.deliverPush(new Date("2026-03-09T04:30:00Z"));
  expect(delivered.map(({ device }) => device.endpoint)).toEqual([opted.endpoint, replacement.endpoint]);
});

it("forecasts an hour without early delivery and catches up across its boundary with current preferences", async () => {
  vi.setSystemTime(new Date("2026-12-14T12:30:00Z"));
  expect((await put(settings(), f.cookies.owner, checkIn)).status).toBe(200);
  const opted = subscription("UTC", ["12:58", "13:10"]);
  const cookie = f.cookies.alice;
  expect((await put(devicePath, cookie, { ...opted,
    categories: { directMessages: false, quickInvites: true, communityChat: true, announcements: true, reactions: true },
  })).status).toBe(200);
  await f.app.deliverPush(new Date("2026-12-14T12:50:00Z"));
  expect(delivered).toHaveLength(0);
  await f.app.deliverPush(new Date("2026-12-14T13:02:00Z"));
  expect(delivered).toHaveLength(1);

  vi.setSystemTime(new Date("2026-12-14T13:08:00Z"));
  expect((await put(`${devicePath}/timing`, cookie, { endpoint: opted.endpoint, timeZone: "UTC", pauseHours: 1 })).status).toBe(200);
  await f.app.deliverPush(new Date("2026-12-14T13:10:00Z"));
  expect(delivered).toHaveLength(1);
  expect((await put(devicePath, cookie, { ...opted, checkInTimes: null,
    categories: { directMessages: false, quickInvites: true },
  })).status).toBe(200);
  expect(await (await f.app.request(`${devicePath}/categories`, { cookie })).json()).toEqual({
    directMessages: false, quickInvites: true, communityChat: true, announcements: true, reactions: true,
    meetupInvitations: false, meetupChanges: false, meetupReplies: false, meetupReminders: false, meetupReminderMinutes: 60,
  });
  const saved = await f.app.request(`${devicePath}/status`, { cookie, json: { endpoint: opted.endpoint, timeZone: "UTC" } });
  expect(await saved.json()).toMatchObject({ on: true, checkInTimes: null, timing: { pausedUntil: "2026-12-14T14:08:00.000Z" } });
});

it("only claims display once with the current session, device time zone, wording and privacy level", async () => {
  vi.setSystemTime(new Date("2026-12-14T08:29:00Z"));
  expect((await put(settings(), f.cookies.owner, checkIn)).status).toBe(200);
  expect((await put(settings(f.otherCommunityId), f.cookies.other, { ...checkIn, message: "The other community." })).status).toBe(200);
  const opted = subscription("UTC", ["08:30", "18:30"]);
  expect((await put(devicePath, f.cookies.alice, opted)).status).toBe(200);
  const second = await f.app.signIn(f.email("alice"));
  expect((await put(devicePath, second, subscription("UTC", [], false))).status).toBe(200);
  const conversation = await f.between("bob", "alice");
  await f.message(await f.send("bob", conversation, "Only the device opted into direct messages can get this"));
  vi.setSystemTime(new Date("2026-12-14T08:30:03Z"));
  await f.app.deliverPush();
  expect(delivered).toHaveLength(2);
  expect(delivered.every(({ payload, device }) => payload.kind === "daily-check-in" && device.endpoint === opted.endpoint)).toBe(true);
  expect(JSON.stringify(delivered.map(({ payload }) => payload))).not.toContain(checkIn.message);
  const own = f.app.db.select().from(dailyCheckInOccurrence).all();
  const member = own.find(({ communityId }) => communityId === f.communityId);
  const other = own.find(({ communityId }) => communityId === f.otherCommunityId);
  if (!member || !other) throw new Error("Expected both communities to deliver a check-in");
  const lookup = (id: string, cookie: string, method = "POST", zone = "UTC") => f.app.request(
    `${devicePath}/${member.deviceId}/check-ins/${id}?timingRevision=0&timeZone=${encodeURIComponent(zone)}`, { cookie, method },
  );
  expect((await lookup(member.id, second)).status).toBe(404);
  expect((await lookup(member.id, f.cookies.bob)).status).toBe(404);
  expect((await lookup(member.id, f.cookies.alice, "POST", "Asia/Tokyo")).status).toBe(404);
  expect((await lookup(member.id, f.cookies.alice, "GET")).status).toBe(404);
  expect((await put(settings(), f.cookies.owner, { ...checkIn, message: "Updated just before display." })).status).toBe(200);
  expect(await (await lookup(member.id, f.cookies.alice)).json()).toEqual({
    title: checkIn.title, body: "Updated just before display.", path: "/c/direct-community/home",
  });
  expect((await lookup(member.id, f.cookies.alice)).status).toBe(404);
  expect((await put(`/api/communities/${f.communityId}/notifications/limit`, f.cookies.owner, { limit: "names" })).status).toBe(200);
  expect(await (await lookup(member.id, f.cookies.alice, "GET")).json()).toEqual({
    title: "Direct community", body: "Daily check-in", path: "/c/direct-community/home",
  });
  expect((await put(`/api/communities/${f.otherCommunityId}/notifications/preferences`, f.cookies.alice, { detail: "private" })).status).toBe(200);
  expect(await (await lookup(other.id, f.cookies.alice)).json()).toEqual({
    title: "Folkstead", body: "New activity", path: "/c/other-direct-community/home",
  });
  await put(settings(), f.cookies.owner, { ...checkIn, enabled: false });
  expect((await lookup(member.id, f.cookies.alice, "GET")).status).toBe(404);
  expect((await lookup(other.id, f.cookies.alice, "GET")).status).toBe(200);
  await put(settings(), f.cookies.owner, checkIn);
  expect((await lookup(member.id, f.cookies.alice, "GET")).status).toBe(404);
});

it("discards quiet or muted occurrences and rechecks consent and pause before retry or display", async () => {
  vi.setSystemTime(new Date("2026-12-14T08:00:00Z"));
  expect((await put(settings(), f.cookies.owner, checkIn)).status).toBe(200);
  expect((await put(settings(f.otherCommunityId), f.cookies.other, checkIn)).status).toBe(200);
  const opted = subscription("UTC", ["08:30", "18:30"]);
  expect((await put(devicePath, f.cookies.alice, opted)).status).toBe(200);
  const timing = (change: object) => put(`${devicePath}/timing`, f.cookies.alice, { endpoint: opted.endpoint, timeZone: "UTC", ...change });
  await timing({ quietHours: { from: "22:00", until: "08:31" } });
  await f.app.deliverPush(new Date("2026-12-14T08:30:00Z"));
  await f.app.deliverPush(new Date("2026-12-14T08:32:00Z"));
  expect(delivered).toHaveLength(0);
  await put(`/api/communities/${f.otherCommunityId}/notifications/preferences`, f.cookies.alice, { muted: true });
  vi.setSystemTime(new Date("2026-12-14T18:30:00Z"));
  status = 503;
  await f.app.deliverPush();
  expect(delivered).toHaveLength(1);
  const notice = delivered[0];
  if (!notice) throw new Error("Expected a check-in");
  await timing({ pauseHours: 1 });
  await timing({ pauseHours: null });
  const { deviceId, messageId, timingRevision } = notice.payload;
  const path = `${devicePath}/${deviceId}/check-ins/${messageId}?timeZone=UTC&timingRevision=${timingRevision}`;
  expect((await f.app.request(path, { cookie: f.cookies.alice, method: "POST" })).status).toBe(404);
  await f.app.deliverPush(new Date("2026-12-14T18:31:00Z"));
  expect(delivered).toHaveLength(1);
});
