import { tmpdir } from "node:os";
import { join as joinPath } from "node:path";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { selfProfileDatesSchema, sharedMemberProfileSchema } from "#profile-dates/contracts";
import { profileDateEntry, profileDateGrant, profileDatesLifecycle, ProfileDatesModule } from "#profile-dates/api";
import { memberExtensions } from "#platform/api";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { membership } from "#platform/api/schema";
import { MembersModule } from "./members.module.js";

// Profile Dates is tested in libs/profile-dates/api; this checks what suspending a member through Members does to the
// dates shared with them and by them.
let app: FeatureTestApp;
interface Person { accountId: string; cookie: string }
const blank: Person = { accountId: "", cookie: "" };
const people = { owner: blank, sharer: blank, recipient: blank, bystander: blank };

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => [MembersModule.register(db, auth, { databasePath: joinPath(tmpdir(), "folkstead-members-test.sqlite") }, memberExtensions({ lifecycle: [profileDatesLifecycle] })), ProfileDatesModule.register(db, auth)]);
  for (const key of ["owner", "sharer", "recipient", "bystander"] as const) {
    const email = "grant-access-" + key + "@example.test";
    people[key] = { accountId: app.register(email), cookie: app.signIn(email) };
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
  const communityId = app.createCommunity(people.owner.accountId, name, "Organizer");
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
