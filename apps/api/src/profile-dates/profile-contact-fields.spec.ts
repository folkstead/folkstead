import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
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
const people = { owner: blank, sharer: blank, recipient: blank, bystander: blank, outsider: blank };
type Sharing = "only-me" | "selected-members" | "member-chooses" | "selected-or-community";

beforeAll(async () => {
  app = await openTestApp();
  for (const key of ["owner", "sharer", "recipient", "bystander", "outsider"] as const) {
    const email = "contacts-" + key + "@example.test";
    await app.register(email, true);
    const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, email)).get();
    if (!account) throw new Error("Missing fixture account");
    people[key] = { email, accountId: account.id, cookie: await app.signIn(email) };
  }
});
afterAll(async () => app?.close());

const settingsPath = (id: string) => "/api/communities/" + id + "/profile-dates/settings";
const mePath = (id: string) => "/api/communities/" + id + "/profile-dates/me";

async function createCommunity(name: string) {
  const response = await app.request("/api/communities", {
    cookie: people.owner.cookie, headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Spend time together", guidelines: "Be kind", displayName: "Organizer", theme: "grove" },
  });
  expect(response.status).toBe(201);
  return communitySchema.parse(await response.json()).id;
}

function join(communityId: string, key: keyof typeof people, displayName: string) {
  const id = randomUUID();
  app.db.insert(membership).values({
    id, communityId, accountId: people[key].accountId, displayName, role: "member", status: "active", createdAt: new Date(),
  }).run();
  return id;
}

async function scenario(name: string, sharing: Sharing = "selected-or-community") {
  const communityId = await createCommunity(name);
  const ids = {
    sharer: join(communityId, "sharer", "Sam Sharer"), recipient: join(communityId, "recipient", "Rae Recipient"),
    bystander: join(communityId, "bystander", "Bo Bystander"),
  };
  const phone = { id: randomUUID(), name: "Phone", type: "phone", helpText: "", archived: false, sharing };
  const email = { id: randomUUID(), name: "Email", type: "email", helpText: "", archived: false, sharing };
  const layout = { sections: [{ id: randomUUID(), name: "Contact", icon: null, fieldIds: [phone.id, email.id], subsections: [] }] };
  async function saveSettings(expectedRevision: number, policy: Sharing = sharing, archived = false) {
    const response = await app.request(settingsPath(communityId), {
      method: "PUT", cookie: people.owner.cookie,
      json: {
        expectedRevision,
        layout: archived ? { sections: layout.sections.map((section) => ({ ...section, fieldIds: [] })) } : layout,
        fields: [{ ...phone, sharing: policy, archived }, { ...email, sharing: policy, archived }],
      },
    });
    expect(response.status).toBe(200);
    return response;
  }
  await saveSettings(0);
  return { communityId, ids, phone, email, layout, saveSettings };
}
type Scenario = Awaited<ReturnType<typeof scenario>>;

const send = (s: Scenario, fieldId: string, json: object, method = "PUT", who: keyof typeof people = "sharer") =>
  app.request(mePath(s.communityId) + "/" + fieldId, { cookie: people[who].cookie, method, json });
async function me(s: Scenario) {
  const response = await app.request(mePath(s.communityId), { cookie: people.sharer.cookie });
  expect(response.status).toBe(200);
  return selfProfileDatesSchema.parse(await response.json());
}
async function profile(s: Scenario, viewer: keyof typeof people) {
  const response = await app.request("/api/communities/" + s.communityId + "/members/" + s.ids.sharer + "/profile", {
    cookie: people[viewer].cookie,
  });
  expect(response.status).toBe(200);
  return sharedMemberProfileSchema.parse(await response.json());
}
const putPhone = (s: Scenario, extra: object = {}, version = 0, value = "+1 (415) 555-0106") =>
  send(s, s.phone.id, { expectedRevision: 1, expectedVersion: version, value, ...extra });
const putEmail = (s: Scenario, extra: object = {}, version = 0, value = "Sam@Example.COM") =>
  send(s, s.email.id, { expectedRevision: 1, expectedVersion: version, value, ...extra });

it("lets only the owner manage phone and email fields and keeps their types fixed", async () => {
  const s = await scenario("Contact settings");
  const read = await app.request(settingsPath(s.communityId), { cookie: people.owner.cookie });
  expect(read.status).toBe(200);
  expect(await read.json()).toMatchObject({ fields: [{ type: "phone", name: "Phone" }, { type: "email", name: "Email" }] });
  expect((await app.request(settingsPath(s.communityId), { cookie: people.sharer.cookie })).status).toBe(404);
  const retyped = await app.request(settingsPath(s.communityId), {
    method: "PUT", cookie: people.owner.cookie,
    json: { expectedRevision: 1, layout: s.layout, fields: [{ ...s.phone, type: "email" }, s.email] },
  });
  expect(retyped.status).toBe(400);
  const extra = await app.request(settingsPath(s.communityId), {
    method: "PUT", cookie: people.owner.cookie,
    json: { expectedRevision: 1, layout: s.layout, fields: [{ ...s.phone, format: "none" }, s.email] },
  });
  expect(extra.status).toBe(400);
});

it("stores a normalized phone and email, reads them back, and clears them", async () => {
  const s = await scenario("Contact values");
  expect((await putPhone(s)).status).toBe(204);
  expect((await putEmail(s)).status).toBe(204);
  const saved = (await me(s)).fields;
  expect(saved).toMatchObject([
    { type: "phone", value: "+14155550106", shared: false, recipients: [], version: 1 },
    { type: "email", value: "Sam@example.com", shared: false, recipients: [], version: 1 },
  ]);
  const settings = await app.request(settingsPath(s.communityId), { cookie: people.owner.cookie });
  expect(JSON.stringify(await settings.json())).not.toMatch(/4155550106|example\.com/);
  expect((await send(s, s.phone.id, { expectedRevision: 1, expectedVersion: 1 }, "DELETE")).status).toBe(204);
  expect((await me(s)).fields[0]).toMatchObject({ type: "phone", value: null });
});

it("rejects invalid phone numbers and emails with a field message", async () => {
  const s = await scenario("Contact validation");
  for (const value of ["555", "415 555 0106", "not a number", ""]) {
    const response = await putPhone(s, {}, 0, value);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_INPUT", fieldErrors: { value: ["Enter a valid phone number."] } });
  }
  for (const value of ["nope", "a@b", "a".repeat(250) + "@example.com"]) {
    const response = await putEmail(s, {}, 0, value);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_INPUT", fieldErrors: { value: ["Enter a valid email address."] } });
  }
  expect((await putPhone(s, {}, 0, "2024-01-01")).status).toBe(400);
  expect((await putPhone(s, { shared: true, recipientIds: [s.ids.recipient] })).status).toBe(400);
  expect((await me(s)).fields).toMatchObject([{ value: null }, { value: null }]);
});

it("shares with the community, selected members, or no one", async () => {
  const s = await scenario("Contact audiences");
  expect((await putPhone(s, { shared: true })).status).toBe(204);
  expect((await putEmail(s, { recipientIds: [s.ids.recipient] })).status).toBe(204);
  expect((await profile(s, "bystander")).fields).toEqual([{
    id: s.phone.id, name: "Phone", type: "phone", value: "+14155550106", audience: "community-members",
  }]);
  const recipient = (await profile(s, "recipient")).fields.sort((a, b) => a.type.localeCompare(b.type));
  expect(recipient).toMatchObject([
    { type: "email", audience: "selected-members", value: "Sam@example.com" },
    { type: "phone", audience: "community-members", value: "+14155550106" },
  ]);
  expect((await profile(s, "owner")).fields.map(({ type }) => type)).toEqual(["phone"]);
  expect((await profile(s, "sharer")).isViewer).toBe(true);
  expect((await me(s)).fields[1]).toMatchObject({ recipients: [{ displayName: "Rae Recipient" }] });
  const hidden = await app.request("/api/communities/" + s.communityId + "/members/" + s.ids.sharer + "/profile", {
    cookie: people.outsider.cookie,
  });
  expect(hidden.status).toBe(404);
});

it("rejects an audience the owner's policy does not offer", async () => {
  const privateOnly = await scenario("Private contacts", "only-me");
  expect((await putPhone(privateOnly, { shared: true })).status).toBe(409);
  expect((await putEmail(privateOnly, { recipientIds: [privateOnly.ids.recipient] })).status).toBe(409);
  const selectedOnly = await scenario("Selected contacts", "selected-members");
  expect((await putPhone(selectedOnly, { shared: true })).status).toBe(409);
  expect((await putPhone(selectedOnly, { recipientIds: [selectedOnly.ids.recipient] })).status).toBe(204);
  const communityOnly = await scenario("Community contacts", "member-chooses");
  expect((await putEmail(communityOnly, { recipientIds: [communityOnly.ids.recipient] })).status).toBe(409);
  expect((await putEmail(communityOnly, { shared: true })).status).toBe(204);
  expect((await putPhone(communityOnly, { recipientIds: [randomUUID()] })).status).toBe(409);
});

it("clears sharing when the owner tightens the policy or archives a field", async () => {
  const s = await scenario("Contact tightening");
  expect((await putPhone(s, { shared: true })).status).toBe(204);
  expect((await putEmail(s, { recipientIds: [s.ids.recipient, s.ids.bystander] })).status).toBe(204);
  await s.saveSettings(1, "member-chooses");
  expect(app.db.select().from(profileDateGrant).where(eq(profileDateGrant.communityId, s.communityId)).all()).toEqual([]);
  expect((await profile(s, "bystander")).fields.map(({ type }) => type)).toEqual(["phone"]);
  await s.saveSettings(2, "selected-members");
  expect((await profile(s, "bystander")).fields).toEqual([]);
  expect(app.db.select({ shared: profileDateEntry.shared }).from(profileDateEntry)
    .where(eq(profileDateEntry.communityId, s.communityId)).all().every(({ shared }) => !shared)).toBe(true);
  await s.saveSettings(3, "selected-or-community", true);
  const own = await me(s);
  expect(own.fields).toEqual([]);
  expect(own.inactiveEntries.sort((a, b) => a.type.localeCompare(b.type))).toMatchObject([
    { type: "email", value: "Sam@example.com" }, { type: "phone", value: "+14155550106" },
  ]);
  expect((await send(s, s.phone.id, { expectedRevision: 4, expectedVersion: 2, value: "+14155550107" })).status).toBe(409);
  const cleared = await send(s, s.email.id, { expectedRevision: 4, expectedVersion: 2 }, "DELETE");
  expect(cleared.status).toBe(204);
  expect((await me(s)).inactiveEntries).toMatchObject([{ type: "phone" }]);
});

it("keeps contact values inside their own community", async () => {
  const first = await scenario("First contacts");
  const second = await scenario("Second contacts");
  expect((await putPhone(first, { shared: true })).status).toBe(204);
  expect((await send(second, first.phone.id, { expectedRevision: 1, expectedVersion: 0, value: "+14155550106" })).status).toBe(404);
  expect((await me(second)).fields).toMatchObject([{ value: null }, { value: null }]);
  expect((await profile(second, "bystander")).fields).toEqual([]);
});
