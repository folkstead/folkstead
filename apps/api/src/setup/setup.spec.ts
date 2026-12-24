import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { accountSetupSchema, communitySetupSchema } from "../../../../libs/contracts/src/setup.js";
import { invitation } from "#invitations/api";
import { generatedInvitationSchema } from "#invitations/contracts";
import { placeholderEmail } from "#platform/api";
import { memberReminder, membership, passkey, user } from "#platform/api/schema";
import { profileDateEntry, profileDateField } from "#profile-dates/api";
import { pushDevice } from "../db/schema/notifications.js";
import { session } from "../db/schema/auth.js";
import { syntheticPushProvider } from "../notifications/push-provider.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let owner: string;
let first: string;
let second: string;

async function createCommunity(cookie: string, name: string) {
  const response = await app.request("/api/communities", {
    cookie, headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Get together", guidelines: "Be kind", displayName: "Owner", theme: "grove" },
  });
  expect(response.status).toBe(201);
  return communitySchema.parse(await response.json()).id;
}

function accountId(name: string) {
  const account = app.db.select().from(user).where(eq(user.email, `${name}@example.test`)).get();
  if (!account) throw new Error(`Missing account ${name}`);
  return account.id;
}

async function person(name: string) {
  await app.register(`${name}@example.test`);
  return { id: accountId(name), cookie: await app.signIn(`${name}@example.test`) };
}

function join(communityId: string, account: string, role: "admin" | "member" = "member") {
  const id = randomUUID();
  app.db.insert(membership).values({ id, communityId, accountId: account, displayName: "Member " + id.slice(0, 8), role, createdAt: new Date() }).run();
  return id;
}

beforeAll(async () => {
  app = await openTestApp({ push: syntheticPushProvider });
  ({ cookie: owner } = await person("setup-owner"));
  first = await createCommunity(owner, "Setup first");
  second = await createCommunity(owner, "Setup second");
});

afterAll(async () => app?.close());

const path = (community: string) => `/api/communities/${community}`;
async function accountSetup(cookie: string, action?: "complete" | { step: string }) {
  const response = await (action === undefined ? app.request("/api/account/setup", { cookie })
    : action === "complete" ? app.request("/api/account/setup/complete", { cookie, method: "POST" })
      : app.request("/api/account/setup/skip", { cookie, json: action }));
  expect(response.status).toBe(200);
  return accountSetupSchema.parse(await response.json());
}
const requestCommunity = (cookie: string, community: string, action?: "complete" | { step: string }) =>
  action === undefined ? app.request(path(community) + "/setup", { cookie })
    : action === "complete" ? app.request(path(community) + "/setup/complete", { cookie, method: "POST" })
      : app.request(path(community) + "/setup/skip", { cookie, json: action });
async function communitySetup(cookie: string, community: string, action?: "complete" | { step: string }) {
  const response = await requestCommunity(cookie, community, action);
  expect(response.status).toBe(200);
  return communitySetupSchema.parse(await response.json());
}
const statuses = (setup: { steps: { id: string; status: string }[] }) => Object.fromEntries(setup.steps.map(({ id, status }) => [id, status]));
const saveTimes = (cookie: string, slots: object[]) => app.request("/api/account/usual-times", { cookie, method: "PUT", json: { slots } });
const remind = (cookie: string, community: string, member: string, id = randomUUID(), expectedAccessVersion = 0) => app.request(
  `${path(community)}/members/${member}/reminders`, { cookie, headers: { "idempotency-key": id }, json: { kind: "setup", expectedAccessVersion } },
);
const pendingSetup = (member: string) => app.db.select().from(memberReminder).where(and(
  eq(memberReminder.membershipId, member), eq(memberReminder.kind, "setup"), eq(memberReminder.pending, true),
)).all();

it("requires a session and accepts only known steps", async () => {
  expect((await app.request("/api/account/setup")).status).toBe(401);
  expect((await app.request(path(first) + "/setup")).status).toBe(401);
  expect((await app.request("/api/account/setup/skip", { cookie: owner, json: { step: "profile-basics" } })).status).toBe(400);
  expect((await requestCommunity(owner, first, { step: "recovery" })).status).toBe(400);
});

it("reads account steps from saved data, remembers skips, and stays complete afterwards", async () => {
  const { id, cookie } = await person("setup-account");
  // A verified email already lets this person back in.
  expect(await accountSetup(cookie)).toEqual({ complete: false, steps: [
    { id: "usual-times", status: "open" }, { id: "notifications", status: "open" }, { id: "recovery", status: "done" },
  ] });
  // Dismissing the planning reminder keeps an empty grid, which is not a saved answer.
  expect((await app.request("/api/account/usual-times/dismiss", { cookie, method: "PUT" })).status).toBe(204);
  expect(statuses(await accountSetup(cookie))["usual-times"]).toBe("open");
  expect((await saveTimes(cookie, [{ day: "mon", part: "evening" }])).status).toBe(200);
  expect(statuses(await accountSetup(cookie))["usual-times"]).toBe("done");

  const signIn = app.db.select({ id: session.id }).from(session).where(eq(session.userId, id)).get();
  if (!signIn) throw new Error("Expected a session");
  const otherCookie = await app.signIn("setup-account@example.test");
  app.db.insert(pushDevice).values({
    id: randomUUID(), accountId: id, sessionId: signIn.id, endpoint: "https://push.example.test/" + id, p256dh: "key", auth: "auth",
  }).run();
  // Alerts belong to the device that turned them on, so another sign-in still offers them.
  expect(statuses(await accountSetup(otherCookie)).notifications).toBe("open");
  expect(await accountSetup(cookie)).toMatchObject({ complete: true, steps: [{ status: "done" }, { status: "done" }, { status: "done" }] });

  expect((await saveTimes(cookie, [])).status).toBe(200);
  app.db.delete(pushDevice).where(eq(pushDevice.accountId, id)).run();
  expect(await accountSetup(cookie)).toMatchObject({ complete: true, steps: [{ status: "open" }, { status: "open" }, { status: "done" }] });
});

it("offers recovery to an account without email until it has a passkey, and finishes when the rest is skipped", async () => {
  const { id, cookie } = await person("setup-email-free");
  app.db.update(user).set({ email: placeholderEmail(id), emailVerified: false, emailFree: true }).where(eq(user.id, id)).run();
  expect(statuses(await accountSetup(cookie)).recovery).toBe("open");
  app.db.insert(passkey).values({ id: randomUUID(), publicKey: "key", userId: id, credentialID: "credential-" + id, counter: 0, deviceType: "singleDevice", backedUp: false }).run();
  expect(statuses(await accountSetup(cookie)).recovery).toBe("done");
  expect(await accountSetup(cookie, { step: "usual-times" })).toMatchObject({ complete: false });
  expect(await accountSetup(cookie, { step: "usual-times" })).toMatchObject({ complete: false });
  expect(await accountSetup(cookie, { step: "notifications" })).toMatchObject({ complete: true });
  expect(statuses(await accountSetup(cookie))).toEqual({ "usual-times": "skipped", notifications: "skipped", recovery: "done" });
});

it("finishes account setup on request and leaves unavailable alerts out", async () => {
  const quiet = await openTestApp();
  try {
    await quiet.register("setup-quiet@example.test");
    const cookie = await quiet.signIn("setup-quiet@example.test");
    const read = async (action = "") => accountSetupSchema.parse(await (await quiet.request("/api/account/setup" + action, { cookie, method: action ? "POST" : "GET" })).json());
    expect((await read()).steps.map(({ id }) => id)).toEqual(["usual-times", "recovery"]);
    expect(await read("/complete")).toMatchObject({ complete: true });
    expect(await read()).toMatchObject({ complete: true, steps: [{ status: "open" }, { status: "done" }] });
  } finally {
    await quiet.close();
  }
});

it("keeps each membership's setup to its own community", async () => {
  const { id, cookie } = await person("setup-member");
  const here = join(first, id);
  join(second, id);
  const outsider = await person("setup-outsider");
  expect((await requestCommunity(outsider.cookie, first)).status).toBe(404);
  expect((await requestCommunity(outsider.cookie, first, { step: "notifications" })).status).toBe(404);
  expect((await requestCommunity(outsider.cookie, first, "complete")).status).toBe(404);

  const open = { "profile-basics": "open", "profile-fields": "open", "usual-times": "open", notifications: "open" };
  expect(statuses(await communitySetup(cookie, first))).toEqual(open);
  const photo = await sharp({ create: { width: 320, height: 320, channels: 3, background: "#7b9380" } }).png().toBuffer();
  expect((await app.request(`${path(first)}/members/me/photo?x=0&y=0&size=1`, {
    method: "PUT", cookie, body: new Uint8Array(photo), headers: { "idempotency-key": randomUUID(), "content-type": "application/octet-stream" },
  })).status).toBe(200);
  expect((await app.request(`${path(first)}/notifications/preferences`, { cookie, method: "PUT", json: { chatMuted: true } })).status).toBe(200);
  expect(statuses(await communitySetup(cookie, first, { step: "profile-fields" }))).toEqual({
    "profile-basics": "done", "profile-fields": "skipped", "usual-times": "open", notifications: "done",
  });
  expect(statuses(await communitySetup(cookie, second))).toEqual(open);

  // Usual times belong to the account, so saving them answers the step in both communities.
  expect((await saveTimes(cookie, [{ day: "sat", part: "morning" }])).status).toBe(200);
  expect(await communitySetup(cookie, first)).toMatchObject({ complete: true, repeat: false });
  const elsewhere = await communitySetup(cookie, second);
  expect(elsewhere.complete).toBe(false);
  expect(statuses(elsewhere)).toEqual({ "profile-basics": "open", "profile-fields": "open", notifications: "open" });
  expect(app.db.select().from(membership).where(eq(membership.id, here)).get()?.setupCompletedAt).toBeInstanceOf(Date);
  expect((await accountSetup(cookie)).complete).toBe(false);
});

it("follows required fields while setup is open and does not reopen for one required later", async () => {
  const { id, cookie } = await person("setup-fields");
  const community = await createCommunity(owner, "Setup fields");
  const member = join(community, id);
  const [about, interests] = app.db.select().from(profileDateField).where(eq(profileDateField.communityId, community)).all();
  if (!about || !interests) throw new Error("Expected the default profile fields");
  const fill = (fieldId: string) => app.db.insert(profileDateEntry).values({ communityId: community, membershipId: member, fieldId, value: "Anything", shared: false, version: 1 }).run();
  const require = (fieldId: string) => app.db.update(profileDateField).set({ required: true }).where(eq(profileDateField.id, fieldId)).run();
  const fields = async () => statuses(await communitySetup(cookie, community))["profile-fields"];
  expect(await fields()).toBe("open");
  fill(about.id);
  expect(await fields()).toBe("done");
  require(interests.id);
  expect(await fields()).toBe("open");
  fill(interests.id);
  expect(await fields()).toBe("done");
  for (const step of ["profile-basics", "usual-times"]) await communitySetup(cookie, community, { step });
  expect(await communitySetup(cookie, community, { step: "notifications" })).toMatchObject({ complete: true });

  const [, , later] = app.db.select().from(profileDateField).where(eq(profileDateField.communityId, community)).all();
  if (!later) throw new Error("Expected a third default field");
  require(later.id);
  expect(await communitySetup(cookie, community)).toMatchObject({ complete: true });
  app.db.update(profileDateField).set({ archived: true }).where(eq(profileDateField.communityId, community)).run();
  expect(await fields()).toBeUndefined();
});

it("starts setup open when someone joins through an invitation", async () => {
  const { cookie } = await person("setup-invited");
  const generated = await app.request(`${path(first)}/invitations/generate`, { cookie: owner, json: { email: "setup-invited@example.test" } });
  expect(generated.status).toBe(201);
  const { url } = generatedInvitationSchema.parse(await generated.json());
  const accepted = await app.request(`/api${new URL(url).pathname}/accept`, {
    cookie, json: { displayName: "Newcomer", guidelinesAccepted: true, guidelines: "Be kind" },
  });
  expect(accepted.status).toBe(201);
  expect(app.db.select().from(invitation).where(eq(invitation.email, "setup-invited@example.test")).get()?.acceptedAt).toBeInstanceOf(Date);
  expect(await communitySetup(cookie, first)).toMatchObject({ complete: false, repeat: false });
});

it("lets an admin ask one member of one community to repeat setup until they finish or dismiss it", async () => {
  const { id, cookie } = await person("setup-repeat");
  const admin = await person("setup-admin");
  const adminId = join(first, admin.id, "admin");
  const here = join(first, id);
  const there = join(second, id);
  const bystander = await person("setup-bystander");
  const bystanderId = join(first, bystander.id);
  for (const [who, community] of [[cookie, first], [cookie, second], [bystander.cookie, first]] as const) await communitySetup(who, community, "complete");
  await communitySetup(cookie, first, { step: "profile-basics" });

  expect((await remind(bystander.cookie, first, here)).status).toBe(404);
  expect((await remind(admin.cookie, second, there)).status).toBe(404);
  expect((await remind(admin.cookie, first, there)).status).toBe(404);
  expect((await remind(admin.cookie, first, adminId)).status).toBe(404);
  const key = randomUUID();
  expect((await Promise.all([remind(admin.cookie, first, here, key), remind(owner, first, here)])).map(({ status }) => status)).toEqual([204, 204]);
  expect(pendingSetup(here)).toHaveLength(1);

  const asked = await communitySetup(cookie, first);
  expect(asked).toMatchObject({ complete: false, repeat: true });
  // Skipped steps are offered again.
  expect(statuses(asked)["profile-basics"]).toBe("open");
  expect(await communitySetup(cookie, second)).toMatchObject({ complete: true, repeat: false });
  expect(await communitySetup(bystander.cookie, first)).toMatchObject({ complete: true, repeat: false });
  expect(pendingSetup(bystanderId)).toEqual([]);
  // Home keeps its list to the other reminders; setup has its own card.
  expect(await (await app.request(`${path(first)}/home`, { cookie })).json()).not.toHaveProperty("reminders");

  expect(await communitySetup(cookie, first, "complete")).toMatchObject({ complete: true, repeat: false });
  expect(pendingSetup(here)).toEqual([]);
  // A retried request must not ask again.
  expect((await remind(admin.cookie, first, here, key)).status).toBe(204);
  expect(await communitySetup(cookie, first)).toMatchObject({ complete: true, repeat: false });

  expect((await remind(admin.cookie, first, here)).status).toBe(204);
  const newer = await communitySetup(cookie, first);
  expect(newer.sequence?.membershipId).toBe(here);
  expect(newer.sequence?.repeatId).not.toBe(asked.sequence?.repeatId);
  for (const [endpoint, body] of [
    ["skip", { step: "profile-basics", sequence: asked.sequence }],
    ["complete", { sequence: asked.sequence }],
  ] as const) {
    expect((await app.request(path(first) + "/setup/" + endpoint, { cookie, json: body })).status).toBe(409);
  }
  expect(await communitySetup(cookie, first)).toEqual(newer);
  for (const step of ["profile-basics", "profile-fields", "usual-times"]) expect(await communitySetup(cookie, first, { step })).toMatchObject({ complete: false, repeat: true });
  expect(await communitySetup(cookie, first, { step: "notifications" })).toMatchObject({ complete: true, repeat: false });
  expect(pendingSetup(here)).toEqual([]);

  const permission = await app.request(`${path(first)}/settings/admin-permissions`, {
    cookie: owner, method: "PATCH", json: { permission: "memberReminders", allowed: false, expectedAllowed: true },
  });
  expect(permission.status).toBe(200);
  expect((await remind(admin.cookie, first, here)).status).toBe(404);
});

it("rolls back completion when the request cannot be cleared", async () => {
  const { id, cookie } = await person("setup-rollback");
  const member = join(first, id);
  expect((await remind(owner, first, member)).status).toBe(204);
  app.db.$client.exec(`CREATE TEMP TRIGGER synthetic_setup_failure BEFORE UPDATE OF pending ON member_reminder
    BEGIN SELECT RAISE(ABORT, 'synthetic setup completion failure'); END`);
  try {
    expect((await requestCommunity(cookie, first, "complete")).status).toBe(500);
  } finally {
    app.db.$client.exec("DROP TRIGGER synthetic_setup_failure");
  }
  expect(app.db.select().from(membership).where(eq(membership.id, member)).get()?.setupCompletedAt).toBeNull();
  expect(await communitySetup(cookie, first)).toMatchObject({ complete: false, repeat: true });
});

it("withdraws a repeat request on suspension and clears setup state on removal", async () => {
  const { id, cookie } = await person("setup-leaver");
  const here = join(first, id);
  const there = join(second, id);
  await communitySetup(cookie, first, "complete");
  expect((await remind(owner, first, here)).status).toBe(204);
  expect((await remind(owner, second, there)).status).toBe(204);
  const access = (status: string, expectedAccessVersion: number) => app.request(`${path(first)}/members/${here}/access`, {
    cookie: owner, method: "PATCH", json: { status, expectedAccessVersion },
  });
  expect((await access("suspended", 0)).status).toBe(200);
  expect((await requestCommunity(cookie, first)).status).toBe(404);
  expect((await remind(owner, first, here, randomUUID(), 1)).status).toBe(404);
  expect((await access("active", 1)).status).toBe(200);
  expect(await communitySetup(cookie, first)).toMatchObject({ complete: true, repeat: false });

  expect((await remind(owner, first, here, randomUUID(), 2)).status).toBe(204);
  expect((await app.request(`${path(first)}/members/${here}`, {
    cookie: owner, method: "DELETE", json: { reason: "member-request", expectedAccessVersion: 2 },
  })).status).toBe(204);
  expect(app.db.select().from(memberReminder).where(eq(memberReminder.membershipId, here)).all()).toEqual([]);
  expect(app.db.select().from(membership).where(eq(membership.id, here)).get()).toMatchObject({ setupCompletedAt: null, setupSkippedSteps: null });
  expect((await requestCommunity(cookie, first)).status).toBe(404);
  expect(await communitySetup(cookie, second)).toMatchObject({ complete: false, repeat: true });
});
