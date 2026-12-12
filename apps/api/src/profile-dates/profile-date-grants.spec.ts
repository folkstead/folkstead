import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { selfProfileDatesSchema, sharedMemberProfileSchema } from "../../../../libs/contracts/src/profile-dates.js";
import { profileDateEntry, profileDateGrant } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
interface Person { email: string; accountId: string; cookie: string }
const blank: Person = { email: "", accountId: "", cookie: "" };
const people = {
  owner: blank, sharer: blank, recipient: blank, bystander: blank, unverified: blank, platformSuspended: blank, revoked: blank,
};
type Sharing = "only-me" | "selected-members" | "member-chooses" | "selected-or-community";

async function createPerson(key: keyof typeof people, verified = true) {
  const email = "grants-" + key.toLowerCase() + "@example.test";
  await app.register(email, verified);
  const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, email)).get();
  if (!account) throw new Error("Missing fixture account");
  people[key] = { email, accountId: account.id, cookie: verified ? await app.signIn(email) : "" };
}

beforeAll(async () => {
  app = await openTestApp();
  for (const key of ["owner", "sharer", "recipient", "bystander"] as const) await createPerson(key);
  await createPerson("unverified", false);
  await createPerson("platformSuspended");
  await createPerson("revoked");
});
afterAll(async () => app?.close());

const settingsPath = (id: string) => "/api/communities/" + id + "/profile-dates/settings";
const mePath = (id: string) => "/api/communities/" + id + "/profile-dates/me";
const emptyLayout = { sections: [] };
const datesSection = (fieldIds: string[]) => ({ id: randomUUID(), name: "Dates", icon: null, fieldIds, subsections: [] });

async function createCommunity(name: string) {
  const response = await app.request("/api/communities", {
    cookie: people.owner.cookie, headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Spend time together", guidelines: "Be kind", displayName: "Organizer", theme: "grove" },
  });
  expect(response.status).toBe(201);
  return communitySchema.parse(await response.json()).id;
}

function join(communityId: string, key: keyof typeof people, displayName: string, status: "active" | "suspended" | "revoked" = "active") {
  const id = randomUUID();
  app.db.insert(membership).values({
    id, communityId, accountId: people[key].accountId, displayName, role: "member", status, createdAt: new Date(),
  }).run();
  return id;
}

async function scenario(name: string, sharing: Sharing = "selected-members") {
  const communityId = await createCommunity(name);
  const ids = {
    sharer: join(communityId, "sharer", "Sam Sharer"), recipient: join(communityId, "recipient", "Rae Recipient"),
    bystander: join(communityId, "bystander", "Bo Bystander"),
  };
  const field = { id: randomUUID(), name: "Birthday", type: "date", format: "month-day", helpText: "", archived: false, sharing };
  const other = { id: randomUUID(), name: "Anniversary", type: "date", format: "month-day", helpText: "", archived: false, sharing };
  const layout = { sections: [datesSection([field.id, other.id])] };
  const base = { fields: [field, other], layout };
  async function saveSettings(expectedRevision: number, policies: [Sharing, Sharing] = [sharing, sharing], archived = false) {
    const response = await app.request(settingsPath(communityId), {
      method: "PUT", cookie: people.owner.cookie,
      json: {
        expectedRevision, layout: archived ? { sections: layout.sections.map((section) => ({ ...section, fieldIds: [] })) } : layout,
        fields: [{ ...field, sharing: policies[0], archived }, { ...other, sharing: policies[1], archived }],
      },
    });
    expect(response.status).toBe(200);
  }
  await saveSettings(0);
  return { communityId, ids, field, other, ...base, saveSettings };
}
type Scenario = Awaited<ReturnType<typeof scenario>>;

function save(s: Scenario, fieldId: string, json: object, who: keyof typeof people = "sharer", method = "PUT") {
  return app.request(mePath(s.communityId) + "/" + fieldId, { cookie: people[who].cookie, method, json });
}
async function me(s: Scenario, who: keyof typeof people = "sharer") {
  const response = await app.request(mePath(s.communityId), { cookie: people[who].cookie });
  expect(response.status).toBe(200);
  return selfProfileDatesSchema.parse(await response.json());
}
async function entry(s: Scenario, fieldId = s.field.id) {
  const found = (await me(s)).fields.find(({ id }) => id === fieldId);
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
function share(s: Scenario, recipientIds: string[], expectedVersion = 0, extra: object = {}, fieldId = s.field.id, value = "04-01") {
  return save(s, fieldId, { expectedRevision: 1, expectedVersion, value, shared: false, recipientIds, ...extra });
}

it("only selected active members read a selectively shared date", async () => {
  const s = await scenario("Selected readers");
  expect((await share(s, [s.ids.recipient])).status).toBe(204);
  const read = await profile(s, "recipient");
  expect(read.fields).toEqual([{ id: s.field.id, name: "Birthday", type: "date", format: "month-day", value: "04-01", audience: "selected-members" }]);
  expect(read.isViewer).toBe(false);
  for (const viewer of ["bystander", "owner"] as const) {
    expect(await profile(s, viewer)).toMatchObject({ fields: [], layout: emptyLayout, isViewer: false });
  }
  expect(await entry(s)).toMatchObject({
    shared: false, recipients: [{ membershipId: s.ids.recipient, displayName: "Rae Recipient" }],
  });
  expect(await profile(s, "sharer")).toMatchObject({ isViewer: true, fields: [], layout: emptyLayout });
});

it("marks the subject as an owner only when they hold the Owner role in this community", async () => {
  const s = await scenario("Owner marker");
  const organizer = app.db.select({ id: membership.id }).from(membership).where(and(
    eq(membership.communityId, s.communityId), eq(membership.role, "owner"),
  )).get();
  if (!organizer) throw new Error("Missing owner membership");
  expect((await profile(s, "recipient", organizer.id)).owner).toBe(true);
  expect((await profile(s, "recipient", s.ids.sharer)).owner).toBe(false);
  expect((await profile(s, "owner", organizer.id))).toMatchObject({ owner: true, isViewer: true });
});

it("the recipient list is visible only to the sharer", async () => {
  const s = await scenario("Private recipients");
  expect((await share(s, [s.ids.recipient, s.ids.bystander])).status).toBe(204);
  const subject = "/api/communities/" + s.communityId + "/members/" + s.ids.sharer + "/profile";
  const responses = [
    await app.request(settingsPath(s.communityId), { cookie: people.owner.cookie }),
    await app.request(mePath(s.communityId), { cookie: people.recipient.cookie }),
    await app.request(subject, { cookie: people.recipient.cookie }),
    await app.request(subject, { cookie: people.bystander.cookie }),
    await app.request(subject, { cookie: people.owner.cookie }),
  ];
  for (const response of responses) {
    expect(response.status).toBe(200);
    const text = JSON.stringify(await response.json());
    expect(text).not.toContain(s.ids.bystander);
    expect(text).not.toContain("Bo Bystander");
    expect(text).not.toContain("\"recipients\":[{");
  }
  expect(await entry(s)).toMatchObject({ recipients: [{ displayName: "Bo Bystander" }, { displayName: "Rae Recipient" }] });
});

it("changing the list applies to the next read", async () => {
  const s = await scenario("Changing lists");
  expect((await share(s, [s.ids.recipient])).status).toBe(204);
  expect((await share(s, [s.ids.recipient, s.ids.bystander], 1)).status).toBe(204);
  expect((await profile(s, "recipient")).fields).toHaveLength(1);
  expect((await profile(s, "bystander")).fields).toHaveLength(1);
  expect((await share(s, [s.ids.bystander], 2)).status).toBe(204);
  expect((await profile(s, "recipient")).fields).toHaveLength(0);
  expect((await profile(s, "bystander")).fields).toHaveLength(1);
  expect((await share(s, [], 3)).status).toBe(204);
  expect((await profile(s, "bystander")).fields).toHaveLength(0);
  expect(await entry(s)).toMatchObject({ value: "04-01", shared: false, recipients: [] });
  expect((await share(s, [s.ids.recipient], 4)).status).toBe(204);
  expect((await save(s, s.field.id, { expectedRevision: 1, expectedVersion: 5 }, "sharer", "DELETE")).status).toBe(204);
  expect(grantRows(s)).toEqual([]);
  expect((await profile(s, "recipient")).fields).toHaveLength(0);
});

it("a selection is per field", async () => {
  const s = await scenario("Per field selection");
  expect((await share(s, [s.ids.recipient])).status).toBe(204);
  expect((await share(s, [], 0, {}, s.other.id, "05-02")).status).toBe(204);
  expect((await profile(s, "recipient")).fields.map(({ id }) => id)).toEqual([s.field.id]);
});

it("recipients must be other active members of this community", async () => {
  const s = await scenario("Recipient validation");
  const other = await scenario("Other recipient community");
  const unverified = join(s.communityId, "unverified", "Unverified");
  const suspended = s.ids.bystander;
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, suspended)).run();
  const revoked = join(s.communityId, "revoked", "Revoked", "revoked");
  const platform = join(s.communityId, "platformSuspended", "Platform");
  app.db.update(user).set({ status: "suspended" }).where(eq(user.id, people.platformSuspended.accountId)).run();
  const invalid = [randomUUID(), s.ids.sharer, other.ids.recipient, other.ids.sharer, suspended, revoked, unverified, platform];
  const bodies = new Set<string>();
  for (const id of invalid) {
    const response = await share(s, [id]);
    expect(response.status).toBe(409);
    const body = JSON.stringify(await response.json());
    expect(body).toContain("PROFILE_DATE_RECIPIENTS_UNAVAILABLE");
    expect(body).not.toContain(id);
    bodies.add(body);
  }
  expect(bodies.size).toBe(1);
  expect((await share(s, [s.ids.recipient, randomUUID()])).status).toBe(409);
  expect(grantRows(s)).toEqual([]);
  expect(await entry(s)).toMatchObject({ value: null, version: 0 });
  app.db.update(user).set({ status: "active" }).where(eq(user.id, people.platformSuspended.accountId)).run();
});

it("rejects invalid recipient requests", async () => {
  const s = await scenario("Recipient requests");
  expect((await share(s, [s.ids.recipient], 0, { shared: true })).status).toBe(400);
  expect((await share(s, ["not-a-uuid"])).status).toBe(400);
  expect((await share(s, Array.from({ length: 201 }, () => randomUUID()))).status).toBe(400);
  expect((await share(s, [s.ids.recipient, s.ids.recipient.toUpperCase()])).status).toBe(204);
  expect(grantRows(s)).toHaveLength(1);
});

it("policy gates which audiences a member may choose", async () => {
  for (const sharing of ["only-me", "member-chooses"] as const) {
    const s = await scenario("No selection " + sharing, sharing);
    const response = await share(s, [s.ids.recipient]);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "PROFILE_DATE_SHARING_UNAVAILABLE" });
  }
  const selected = await scenario("No community " + "selected-members");
  const rejected = await share(selected, [], 0, { shared: true });
  expect(rejected.status).toBe(409);
  expect(await rejected.json()).toMatchObject({ code: "PROFILE_DATE_SHARING_UNAVAILABLE" });
  const both = await scenario("Both audiences", "selected-or-community");
  expect((await share(both, [both.ids.recipient])).status).toBe(204);
  expect((await share(both, [], 1, { shared: true })).status).toBe(204);
  expect(grantRows(both)).toEqual([]);
  expect((await profile(both, "bystander")).fields).toMatchObject([{ audience: "community-members" }]);
  expect(await entry(both)).toMatchObject({ shared: true, recipients: [] });
});

it("the database confines grants to one community and cascades them", async () => {
  const s = await scenario("Grant constraints");
  const other = await scenario("Grant constraints elsewhere");
  expect((await share(s, [s.ids.recipient])).status).toBe(204);
  const scope = { communityId: s.communityId, membershipId: s.ids.sharer, fieldId: s.field.id };
  expect(() => app.db.insert(profileDateGrant).values({ ...scope, recipientId: other.ids.recipient }).run()).toThrow();
  expect(() => app.db.insert(profileDateGrant).values({ ...scope, recipientId: s.ids.sharer }).run()).toThrow();
  app.db.delete(membership).where(eq(membership.id, s.ids.recipient)).run();
  expect(grantRows(s)).toEqual([]);
  expect(app.db.select().from(profileDateEntry).where(eq(profileDateEntry.membershipId, s.ids.sharer)).all()).toHaveLength(1);
  expect((await share(s, [s.ids.bystander], 1)).status).toBe(204);
  app.db.delete(membership).where(eq(membership.id, s.ids.sharer)).run();
  expect(grantRows(s)).toEqual([]);
  expect(app.db.select().from(profileDateEntry).where(eq(profileDateEntry.membershipId, s.ids.sharer)).all()).toEqual([]);
});

it("tightening clears only the audience that is no longer allowed", async () => {
  const s = await scenario("Tightening", "selected-or-community");
  const second = { expectedRevision: 1, expectedVersion: 0, value: "06-01", shared: true };
  expect((await share(s, [s.ids.recipient])).status).toBe(204);
  expect((await save(s, s.other.id, second)).status).toBe(204);
  const readable = async (who: keyof typeof people) => (await profile(s, who)).fields.map(({ id }) => id).sort();
  const both = [s.field.id, s.other.id].sort();
  expect(await readable("recipient")).toEqual(both);

  await s.saveSettings(1, ["member-chooses", "member-chooses"]);
  expect(await entry(s)).toMatchObject({ version: 2, recipients: [], shared: false });
  expect(await entry(s, s.other.id)).toMatchObject({ version: 1, shared: true });
  expect(await readable("recipient")).toEqual([s.other.id]);
  await s.saveSettings(2, ["selected-or-community", "selected-or-community"]);
  expect(await readable("recipient")).toEqual([s.other.id]);
  expect((await share(s, [s.ids.recipient], 1)).status).toBe(409);
  expect((await save(s, s.field.id, { expectedRevision: 3, expectedVersion: 2, value: "04-01", shared: false, recipientIds: [s.ids.recipient] })).status)
    .toBe(204);
  expect(await readable("recipient")).toEqual(both);

  await s.saveSettings(3, ["selected-members", "selected-members"]);
  expect(await entry(s, s.other.id)).toMatchObject({ version: 2, shared: false });
  expect(await entry(s)).toMatchObject({ version: 3, recipients: [{ membershipId: s.ids.recipient }] });
  expect(await readable("recipient")).toEqual([s.field.id]);

  await s.saveSettings(4, ["only-me", "only-me"]);
  expect(await entry(s)).toMatchObject({ version: 4, recipients: [] });
  expect(grantRows(s)).toEqual([]);

  await s.saveSettings(5, ["selected-members", "selected-members"]);
  expect((await save(s, s.field.id, { expectedRevision: 6, expectedVersion: 4, value: "04-01", shared: false, recipientIds: [s.ids.recipient] })).status)
    .toBe(204);
  await s.saveSettings(6, ["selected-members", "selected-members"], true);
  await s.saveSettings(7, ["selected-members", "selected-members"]);
  expect(await readable("recipient")).toEqual([]);
  expect(grantRows(s)).toEqual([]);
});

it("other fields and communities keep their choices when one policy tightens", async () => {
  const s = await scenario("Tight field", "selected-members");
  const other = await scenario("Tight elsewhere", "selected-members");
  expect((await share(s, [s.ids.recipient])).status).toBe(204);
  expect((await share(s, [s.ids.recipient], 0, {}, s.other.id)).status).toBe(204);
  expect((await share(other, [other.ids.recipient])).status).toBe(204);
  await s.saveSettings(1, ["only-me", "selected-members"]);
  expect(await entry(s)).toMatchObject({ recipients: [] });
  expect(await entry(s, s.other.id)).toMatchObject({ version: 1, recipients: [{ membershipId: s.ids.recipient }] });
  expect(grantRows(other)).toHaveLength(1);
});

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
