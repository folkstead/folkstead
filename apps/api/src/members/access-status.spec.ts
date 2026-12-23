import { createECDH, randomBytes, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { memberAccessListSchema } from "#members/contracts";
import { noNotificationCategories } from "#contracts/notifications";
import { MemberAccessStatuses } from "#platform/api";
import { community, memberReminder, membership } from "#platform/api/schema";
import { accountUsualTimes } from "#usual-times/api";
import type { AppConfig } from "../config.js";
import { session } from "../db/schema/auth.js";
import { notificationPreference, pushDevice } from "../db/schema/notifications.js";
import { notificationsAccessStatus } from "../notifications/notification-tools.js";
import { PushDevices } from "../notifications/push-devices.js";
import { syntheticPushProvider } from "../notifications/push-provider.js";
import { addMember, createCommunity, createPerson, insertAccount, setSwitches } from "../testing/community-world.js";
import type { Person } from "../testing/community-world.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let owner: Person;
let member: Person;
let garden: string;
let library: string;
let gardenMember: string;
let libraryMember: string;

beforeAll(async () => {
  app = await openTestApp({ push: syntheticPushProvider });
  owner = await createPerson(app, "access-status-owner@example.test");
  member = await createPerson(app, "access-status-member@example.test");
  garden = await createCommunity(app, owner, "Status Garden");
  library = await createCommunity(app, owner, "Status Library");
  gardenMember = addMember(app, garden, member, "Garden Neighbor");
  libraryMember = addMember(app, library, member, "Library Neighbor");
});
afterAll(async () => app?.close());
beforeEach(() => {
  app.db.delete(pushDevice).run();
  app.db.delete(notificationPreference).run();
  app.db.delete(memberReminder).run();
  app.db.delete(accountUsualTimes).run();
  app.db.update(membership).set({ status: "active", setupCompletedAt: null }).run();
});

async function read(communityId: string, target = app, cookie = owner.cookie) {
  const response = await target.request(`/api/communities/${communityId}/members/access`, { cookie });
  expect(response.status).toBe(200);
  const text = await response.text();
  return { text, members: memberAccessListSchema.parse(JSON.parse(text)).members };
}

async function status(communityId: string, membershipId: string) {
  const row = (await read(communityId)).members.find((entry) => entry.membershipId === membershipId);
  if (!row) throw new Error("Missing member");
  return row;
}

const notifications = async (communityId = garden, id = gardenMember) => (await status(communityId, id)).notificationsStatus;
const setup = async (communityId = garden, id = gardenMember) => (await status(communityId, id)).setupStatus;

async function put(path: string, json: object, cookie = member.cookie) {
  const response = await app.request(path, { cookie, method: "PUT", json });
  expect(response.status).toBe(200);
}

async function registerDevice(cookie = member.cookie, extra: object = {}) {
  const endpoint = `https://updates.push.services.mozilla.com/wpush/v2/${randomBytes(32).toString("base64url")}`;
  const keys = { p256dh: createECDH("prime256v1").generateKeys().toString("base64url"), auth: randomBytes(16).toString("base64url") };
  await put("/api/notifications/device", { endpoint, expirationTime: null, keys, ...extra }, cookie);
  return endpoint;
}

const preferences = (communityId: string, json: object) => put(`/api/communities/${communityId}/notifications/preferences`, json);

it("records the switching prompt on restoration and retires it when that membership is removed", async () => {
  const app = await openTestApp();
  try {
    const owner = await createPerson(app, "switch-prompt-owner@example.test");
    const restored = await createPerson(app, "switch-prompt-restored@example.test");
    const observer = await createPerson(app, "switch-prompt-observer@example.test");
    const garden = await createCommunity(app, owner, "Switch Prompt Garden");
    const library = await createCommunity(app, owner, "Switch Prompt Library");
    addMember(app, garden, restored, "Garden Switcher");
    const target = addMember(app, library, restored, "Library Switcher");
    addMember(app, library, observer, "Library Observer");
    const path = `/api/communities/${library}/members/${target}`;
    const change = (status: "active" | "suspended", expectedAccessVersion: number) =>
      app.request(path + "/access", { cookie: owner.cookie, method: "PATCH", json: { status, expectedAccessVersion } });
    const claim = (id: string, cookie = restored.cookie) =>
      app.request(`/api/me/communities/${id}/switching-prompt`, { cookie, method: "POST" });

    expect((await change("suspended", 0)).status).toBe(200);
    expect((await claim(library)).status).toBe(404);
    expect((await change("active", 1)).status).toBe(200);
    const slug = app.db.select({ slug: community.slug }).from(community).where(eq(community.id, library)).get()?.slug;
    if (!slug) throw new Error("Expected the library");
    const view = (cookie: string) => app.request("/api/communities/" + slug, { cookie });
    expect(await (await view(restored.cookie)).json()).toHaveProperty("switchingPromptPending", true);
    expect(await (await view(observer.cookie)).json()).not.toHaveProperty("switchingPromptPending");
    expect(await (await claim(library, observer.cookie)).json()).toEqual({ show: false });
    expect(await (await claim(garden)).json()).toEqual({ show: false });
    expect((await app.request(path, {
      cookie: owner.cookie, method: "DELETE", json: { reason: "member-request", expectedAccessVersion: 2 },
    })).status).toBe(204);
    expect((await claim(library)).status).toBe(404);
    addMember(app, library, restored, "New Library Profile");
    expect(await (await claim(library)).json()).toEqual({ show: false });
  } finally {
    await app.close();
  }
});

it("reports setup for this community only, and an open request to repeat it", async () => {
  expect(await setup()).toBe("pending");
  app.db.update(membership).set({ setupCompletedAt: new Date() }).where(eq(membership.id, gardenMember)).run();
  expect(await setup()).toBe("complete");
  expect(await setup(library, libraryMember)).toBe("pending");

  const ask = (kind: string) => app.request(`/api/communities/${garden}/members/${gardenMember}/reminders`, {
    cookie: owner.cookie, headers: { "idempotency-key": randomUUID() }, json: { kind, expectedAccessVersion: 0 },
  });
  expect((await ask("usual-times")).status).toBe(204);
  expect(await setup()).toBe("complete");
  expect((await ask("setup")).status).toBe(204);
  expect(await setup()).toBe("reprompted");
  expect(await setup(library, libraryMember)).toBe("pending");
  const finished = await app.request(`/api/communities/${garden}/setup/complete`, { cookie: member.cookie, method: "POST" });
  expect(finished.status).toBe(200);
  expect(await setup()).toBe("complete");
});

it("says only whether usual times are set", async () => {
  const set = async () => (await status(garden, gardenMember)).usualTimesSet;
  expect(await set()).toBe(false);
  // Dismissing the first prompt saves an empty list.
  app.db.insert(accountUsualTimes).values({ accountId: member.accountId, slots: "[]", checkedAt: new Date() }).run();
  expect(await set()).toBe(false);
  await put("/api/account/usual-times", { slots: [{ day: "sun", part: "evening" }], timeZone: "Europe/London" });
  expect(await set()).toBe(true);
  expect((await read(garden)).text).not.toMatch(/sun|evening|london|zone|slots/i);
  expect((await read(garden)).members.filter(({ usualTimesSet }) => usualTimesSet).map(({ membershipId }) => membershipId)).toEqual([gardenMember]);
});

it("keeps quiet hours and pauses out of the notification status", async () => {
  expect(await notifications()).toBe("not-reachable");
  const endpoint = await registerDevice();
  const tested = async () => {
    const response = await app.request(`/api/communities/${garden}/notifications/reachability`, { cookie: owner.cookie });
    return response.text();
  };
  expect(await tested()).toContain(gardenMember);
  const before = (await read(garden)).text;
  expect(await notifications()).toBe("reachable");
  const clock = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString().slice(11, 16);
  const quietHours = { from: clock(-2), until: clock(2) };
  // Quiet hours alone, then both, then the pause alone.
  for (const timing of [{ quietHours }, { pauseHours: 1 }, { quietHours: null }]) {
    await put("/api/notifications/device/timing", { endpoint, timeZone: "UTC", ...timing });
    // The test tool needs a device that would alert now; Member Access must not change with the member's timing.
    expect(await tested()).not.toContain(gardenMember);
    expect((await read(garden)).text).toBe(before);
  }
});

it("follows mutes, choices, and features in this community, and needs a signed-in device", async () => {
  await registerDevice(member.cookie, { categories: { ...noNotificationCategories, communityChat: true } });
  expect(await notifications()).toBe("reachable");
  await preferences(garden, { muted: true });
  expect(await notifications()).toBe("not-reachable");
  expect(await notifications(library, libraryMember)).toBe("reachable");
  await preferences(garden, { muted: false, chatMuted: true });
  expect(await notifications()).toBe("not-reachable");
  await preferences(garden, { chatMuted: false });
  expect(await notifications()).toBe("reachable");
  setSwitches(app, garden, { chat: "off" });
  expect(await notifications()).toBe("not-reachable");
  expect(await notifications(library, libraryMember)).toBe("reachable");
  setSwitches(app, garden, {});

  app.db.delete(pushDevice).run();
  const second = await app.signIn("access-status-member@example.test");
  await registerDevice(second);
  expect(await notifications()).toBe("reachable");
  const registered = app.db.select({ sessionId: pushDevice.sessionId }).from(pushDevice).get();
  if (!registered) throw new Error("Missing device");
  app.db.update(session).set({ expiresAt: new Date(Date.now() - 1_000) }).where(eq(session.id, registered.sessionId)).run();
  expect(await notifications()).toBe("not-reachable");
});

it("shows the same fields for suspended members, whom the community no longer notifies", async () => {
  await registerDevice();
  await put("/api/account/usual-times", { slots: [{ day: "mon", part: "morning" }] });
  app.db.update(membership).set({ setupCompletedAt: new Date() }).where(eq(membership.id, gardenMember)).run();
  const { accessVersion } = await status(garden, gardenMember);
  const suspended = await app.request(`/api/communities/${garden}/members/${gardenMember}/access`, {
    cookie: owner.cookie, method: "PATCH", json: { status: "suspended", expectedAccessVersion: accessVersion },
  });
  expect(suspended.status).toBe(200);
  expect(await status(garden, gardenMember)).toEqual({
    membershipId: gardenMember, displayName: "Garden Neighbor", role: "member", status: "suspended", accessVersion: accessVersion + 1,
    lastActiveOn: null, setupStatus: "complete", usualTimesSet: true, notificationsStatus: "not-reachable",
  });
  expect(await status(library, libraryMember)).toMatchObject({ status: "active", setupStatus: "pending", notificationsStatus: "reachable" });
});

it("shows admins nothing about terms, devices, timing, or other communities", async () => {
  await registerDevice();
  const { text, members } = await read(garden);
  for (const row of members) {
    expect(Object.keys(row).sort()).toEqual(["accessVersion", "displayName", "lastActiveOn", "membershipId", "notificationsStatus", "role",
      "setupStatus", "status", "usualTimesSet"]);
  }
  expect(text).not.toMatch(/terms|guidelines|device|quiet|pause|muted|categor|email/i);
  for (const hidden of [library, libraryMember, "Library Neighbor", member.accountId]) expect(text).not.toContain(hidden);
  const denied = await app.request(`/api/communities/${garden}/members/access`, { cookie: member.cookie });
  expect(denied.status).toBe(404);
});

it("reads the list with the same number of queries however many members it has", async () => {
  await read(garden);
  const prepare = vi.spyOn(app.db.$client, "prepare");
  try {
    const count = async () => {
      prepare.mockClear();
      await read(garden);
      return prepare.mock.calls.length;
    };
    const few = await count();
    expect(few).toBeGreaterThan(0);
    for (let index = 0; index < 20; index++) {
      const accountId = insertAccount(app, `access-status-many-${index}@example.test`);
      addMember(app, garden, { accountId, cookie: "" }, `Many ${index}`);
      app.db.insert(accountUsualTimes).values({ accountId, slots: "[]", checkedAt: new Date() }).run();
    }
    expect(await count()).toBe(few);
  } finally {
    prepare.mockRestore();
  }
});

it("reports notifications as unknown, not unreachable, while they are unavailable", async () => {
  const other = await openTestApp();
  try {
    const someone = await createPerson(other, "access-status-unknown@example.test");
    const communityId = await createCommunity(other, someone, "Unknown Status");
    expect((await read(communityId, other, someone.cookie)).members.map((row) => row.notificationsStatus)).toEqual(["unknown"]);
  } finally {
    await other.close();
  }
  // The hosted demo stays unknown even with push configured and a registered device.
  await registerDevice();
  const current = app.db.select().from(community).where(eq(community.id, garden)).get();
  if (!current) throw new Error("Missing community");
  const at = (config: Pick<AppConfig, "local" | "demo">) => {
    const devices = new PushDevices(app.db, { origin: "https://example.test", secret: "", databasePath: "", nativeOrigins: [], staffEmails: [], webPush: "web", ...config });
    const statuses = new MemberAccessStatuses([notificationsAccessStatus(devices)]);
    return statuses.for(app.db, { community: current, subjectIds: [gardenMember], now: new Date() }).get(gardenMember)?.notificationsStatus;
  };
  expect(at({ local: false })).toBe("reachable");
  expect(at({ local: false, demo: { cookiePrefix: "folkstead-demo-test" } })).toBe("unknown");
});
