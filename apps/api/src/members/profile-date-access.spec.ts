import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { selfProfileDatesSchema, sharedMemberProfileSchema } from "#profile-dates/contracts";
import { profileDateEntry, profileDateGrant } from "#profile-dates/api";
import { openTestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";
import type { TestApp } from "../testing/test-app.js";

// Profile Dates is tested in libs/profile-dates/api; this checks, with the whole app, what suspending a member through
// Members does to the dates shared with them and by them.
let app: TestApp;
interface Person { accountId: string; cookie: string }
const blank: Person = { accountId: "", cookie: "" };
const people = { owner: blank, sharer: blank, recipient: blank, bystander: blank };

beforeAll(async () => {
  app = await openTestApp();
  for (const key of ["owner", "sharer", "recipient", "bystander"] as const) {
    const email = "grant-access-" + key + "@example.test";
    await app.register(email);
    const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, email)).get();
    if (!account) throw new Error("Missing fixture account");
    people[key] = { accountId: account.id, cookie: await app.signIn(email) };
  }
});
afterAll(async () => app?.close());

const mePath = (id: string) => "/api/communities/" + id + "/profile-dates/me";

function join(communityId: string, key: keyof typeof people, displayName: string) {
  const id = randomUUID();
  app.db.insert(membership).values({
    id, communityId, accountId: people[key].accountId, displayName, role: "member", status: "active", createdAt: new Date(),
  }).run();
  return id;
}

async function scenario(name: string) {
  const created = await app.request("/api/communities", {
    cookie: people.owner.cookie, headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Spend time together", guidelines: "Be kind", displayName: "Organizer", theme: "grove" },
  });
  expect(created.status).toBe(201);
  const communityId = communitySchema.parse(await created.json()).id;
  const ids = {
    sharer: join(communityId, "sharer", "Sam Sharer"), recipient: join(communityId, "recipient", "Rae Recipient"),
    bystander: join(communityId, "bystander", "Bo Bystander"),
  };
  const field = { id: randomUUID(), name: "Birthday", type: "date", format: "month-day", helpText: "", archived: false, sharing: "selected-members" };
  const settings = await app.request("/api/communities/" + communityId + "/profile-dates/settings", {
    method: "PUT", cookie: people.owner.cookie,
    json: { expectedRevision: 0, fields: [field], layout: { sections: [{ id: randomUUID(), name: "Dates", icon: null, fieldIds: [field.id], subsections: [] }] } },
  });
  expect(settings.status).toBe(200);
  return { communityId, ids, field };
}
type Scenario = Awaited<ReturnType<typeof scenario>>;

function share(s: Scenario, recipientIds: string[], expectedVersion = 0) {
  return app.request(mePath(s.communityId) + "/" + s.field.id, {
    cookie: people.sharer.cookie, method: "PUT",
    json: { expectedRevision: 1, expectedVersion, value: "04-01", shared: false, recipientIds },
  });
}
async function entry(s: Scenario) {
  const response = await app.request(mePath(s.communityId), { cookie: people.sharer.cookie });
  expect(response.status).toBe(200);
  const found = selfProfileDatesSchema.parse(await response.json()).fields.find(({ id }) => id === s.field.id);
  if (!found) throw new Error("Missing field");
  return found;
}
async function profile(s: Scenario, viewer: keyof typeof people, subjectId: string = s.ids.sharer) {
  const response = await app.request("/api/communities/" + s.communityId + "/members/" + subjectId + "/profile", {
    cookie: people[viewer].cookie,
  });
  expect(response.status).toBe(200);
  return sharedMemberProfileSchema.parse(await response.json());
}
const grantRows = (s: Scenario) => app.db.select().from(profileDateGrant).where(eq(profileDateGrant.communityId, s.communityId)).all();

async function setAccess(s: Scenario, membershipId: string, status: "suspended" | "active", expectedAccessVersion: number) {
  const response = await app.request("/api/communities/" + s.communityId + "/members/" + membershipId + "/access", {
    method: "PATCH", cookie: people.owner.cookie, json: { status, expectedAccessVersion },
  });
  expect(response.status).toBe(200);
}

it("a suspended recipient must be selected again after restoration", async () => {
  const s = await scenario("Suspended recipient");
  expect((await share(s, [s.ids.recipient])).status).toBe(204);
  await setAccess(s, s.ids.recipient, "suspended", 0);
  expect(grantRows(s)).toEqual([]);
  expect(await entry(s)).toMatchObject({ version: 2, recipients: [] });
  await setAccess(s, s.ids.recipient, "active", 1);
  expect((await profile(s, "recipient")).fields).toEqual([]);
  expect((await share(s, [s.ids.recipient], 1)).status).toBe(409);
  expect((await share(s, [s.ids.recipient], 2)).status).toBe(204);
  expect((await profile(s, "recipient")).fields).toHaveLength(1);
});

it("suspending the sharer keeps their choices", async () => {
  const s = await scenario("Suspended sharer");
  expect((await share(s, [s.ids.recipient])).status).toBe(204);
  await setAccess(s, s.ids.sharer, "suspended", 0);
  expect((await app.request("/api/communities/" + s.communityId + "/members/" + s.ids.sharer + "/profile", {
    cookie: people.recipient.cookie,
  })).status).toBe(404);
  await setAccess(s, s.ids.sharer, "active", 1);
  expect((await profile(s, "recipient")).fields).toHaveLength(1);
});

it("a suspended member's received grants in another community are untouched", async () => {
  const s = await scenario("Suspension scope");
  const other = await scenario("Suspension scope elsewhere");
  expect((await share(s, [s.ids.recipient])).status).toBe(204);
  expect((await share(other, [other.ids.recipient])).status).toBe(204);
  await setAccess(s, s.ids.recipient, "suspended", 0);
  expect(grantRows(other)).toHaveLength(1);
  expect(app.db.select().from(profileDateEntry).where(and(
    eq(profileDateEntry.communityId, other.communityId), eq(profileDateEntry.membershipId, other.ids.sharer),
  )).get()).toMatchObject({ version: 1 });
});
