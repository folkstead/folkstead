import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { and, eq } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { profileDateSettingsSchema, selfProfileDatesSchema, sharedMemberProfileSchema } from "../../../../libs/contracts/src/profile-dates.js";
import { openDatabase } from "../db/database.js";
import { profileDateEntry, profileDateField, profileDateGrant, profileFieldChoice, profileFieldOption } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let owner: string;
const people = {
  member: { cookie: "", accountId: "" }, viewer: { cookie: "", accountId: "" }, outsider: { cookie: "", accountId: "" },
};
type Person = keyof typeof people;

beforeAll(async () => {
  app = await openTestApp();
  await app.register("choices-owner@example.test");
  owner = await app.signIn("choices-owner@example.test");
  for (const key of ["member", "viewer", "outsider"] as const) {
    const email = "choices-" + key + "@example.test";
    await app.register(email);
    const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, email)).get();
    if (!account) throw new Error("Missing fixture account");
    people[key] = { cookie: await app.signIn(email), accountId: account.id };
  }
});
afterAll(async () => app?.close());

const settingsPath = (id: string) => "/api/communities/" + id + "/profile-dates/settings";

async function createCommunity(name: string) {
  const response = await app.request("/api/communities", {
    cookie: owner, headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Spend time together", guidelines: "Be kind", displayName: "Organizer", theme: "grove" },
  });
  expect(response.status).toBe(201);
  return communitySchema.parse(await response.json()).id;
}

const option = (label: string, id = randomUUID()) => ({ id, label });
const choiceField = (options = [option("Can host"), option("Can drive"), option("Can set up")], extra: object = {}) => ({
  id: randomUUID(), type: "choice", name: "Volunteer interests", helpText: "Tick what you like.",
  archived: false, required: false, sharing: "community-visible", selection: "multiple", options, ...extra,
});
const dateField = (extra: object = {}) => ({
  id: randomUUID(), type: "date", name: "Birthday", helpText: "", format: "month-day", archived: false, required: false, sharing: "member-chooses", ...extra,
});

interface SaveField { id: string; archived: unknown; [key: string]: unknown }

async function scenario(name: string) {
  const communityId = await createCommunity(name);
  const sectionId = randomUUID();
  const layoutOf = (fieldIds: string[]) => ({ sections: [{ id: sectionId, name: "Dates", icon: null, fieldIds, subsections: [] }] });
  const put = (json: object) => app.request(settingsPath(communityId), { method: "PUT", cookie: owner, json });
  const read = async () => {
    const response = await app.request(settingsPath(communityId), { cookie: owner });
    expect(response.status).toBe(200);
    return profileDateSettingsSchema.parse(await response.json());
  };
  async function save(fields: SaveField[], expectedRevision?: number) {
    const current = await read();
    const response = await put({
      expectedRevision: expectedRevision ?? current.revision, fields,
      layout: layoutOf(fields.filter(({ archived }) => archived === false).map(({ id }) => id)),
    });
    return response;
  }
  function join(who: Person, status: "active" | "suspended" = "active") {
    const id = randomUUID();
    app.db.insert(membership).values({
      id, communityId, accountId: people[who].accountId, displayName: who, role: "member", status, createdAt: new Date(),
    }).run();
    return id;
  }
  const mePath = "/api/communities/" + communityId + "/profile-dates/me";
  const write = (fieldId: string, json: object, who: Person = "member", method = "PUT") =>
    app.request(mePath + "/" + fieldId, { cookie: people[who].cookie, method, json });
  async function me(who: Person = "member") {
    const response = await app.request(mePath, { cookie: people[who].cookie });
    expect(response.status).toBe(200);
    return selfProfileDatesSchema.parse(await response.json());
  }
  const profilePath = (membershipId: string, id = communityId) => "/api/communities/" + id + "/members/" + membershipId + "/profile";
  async function profile(membershipId: string, viewer: Person | "owner" = "viewer") {
    const response = await app.request(profilePath(membershipId), { cookie: viewer === "owner" ? owner : people[viewer].cookie });
    expect(response.status).toBe(200);
    return sharedMemberProfileSchema.parse(await response.json());
  }
  return { communityId, layoutOf, put, read, save, join, write, me, profile, profilePath };
}

it("choice settings add a field with ordered options and report each field's type", async () => {
  const s = await scenario("Choice add");
  const date = dateField();
  const choice = choiceField();
  const response = await s.save([date, choice]);
  expect(response.status).toBe(200);
  const settings = profileDateSettingsSchema.parse(await response.json());
  expect(settings.fields).toEqual([date, choice]);
  expect(settings.layout.sections[0]?.fieldIds).toEqual([date.id, choice.id]);
  expect(app.db.select({ type: profileDateField.type, format: profileDateField.format }).from(profileDateField)
    .where(eq(profileDateField.id, choice.id)).get()).toEqual({ type: "choice", format: "multiple" });
});

it("choice settings reject bad option sets", async () => {
  const s = await scenario("Choice bad options");
  const many = Array.from({ length: 21 }, (_, index) => option("Option " + index));
  const cases: SaveField[] = [
    choiceField([]),
    choiceField(many),
    choiceField([option("   ")]),
    choiceField([option("x".repeat(61))]),
    choiceField([option("Can host"), option("  can   HOST ")]),
    choiceField([option("Can host"), option("Ｃan host")]),
    choiceField([option("A", "11111111-1111-4111-8111-111111111111"), option("B", "11111111-1111-4111-8111-111111111111")]),
    choiceField(undefined, { format: "multiple" }),
    choiceField(undefined, { sharing: "member-chooses" }),
    choiceField(undefined, { sharing: "only-me" }),
    dateField({ sharing: "community-visible" }),
  ];
  for (const field of cases) {
    const response = await s.save([field], 0);
    expect(response.status).toBe(400);
  }
  expect((await s.read()).revision).toBe(0);
});

it("choice settings errors name fields rather than dates", async () => {
  const s = await scenario("Choice messages");
  const choice = choiceField();
  const errorOf = async (response: Response) => JSON.stringify(await response.json());
  expect(await errorOf(await s.put({ expectedRevision: 0, fields: [choice, choice], layout: s.layoutOf([choice.id]) })))
    .toContain("Use a unique ID for each field.");
  expect(await errorOf(await s.put({ expectedRevision: 0, fields: [choice], layout: s.layoutOf([]) })))
    .toContain("Place each active field exactly once.");
  expect((await s.save([choice])).status).toBe(200);
  expect(await errorOf(await s.put({ expectedRevision: 1, fields: [], layout: s.layoutOf([]) })))
    .toContain("Archive saved fields instead of removing them.");
});

it("choice settings keep a saved field's type and Community Visible policy fixed", async () => {
  const s = await scenario("Choice fixed");
  const date = dateField();
  const choice = choiceField();
  expect((await s.save([date, choice])).status).toBe(200);
  const before = await s.read();
  const asChoice = { ...choice, id: date.id, name: date.name };
  const asDate = dateField({ id: choice.id, name: choice.name });
  const otherPolicy = { ...choice, sharing: "only-me" };
  for (const fields of [[asChoice, choice], [date, asDate], [date, otherPolicy]]) {
    const response = await s.save(fields);
    expect(response.status).toBe(400);
  }
  expect(await s.read()).toEqual(before);
});

it("choice settings reject option IDs from another community or field", async () => {
  const s = await scenario("Choice ids");
  const other = await scenario("Choice ids elsewhere");
  const mine = choiceField();
  const theirs = choiceField();
  expect((await s.save([mine])).status).toBe(200);
  expect((await other.save([theirs])).status).toBe(200);
  const stolen = theirs.options[0];
  if (!stolen || !mine.options[0]) throw new Error("Missing option");
  const second = choiceField([option("Taken", stolen.id)]);
  const response = await s.save([mine, second]);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ fieldErrors: { fields: ["Use IDs belonging to this community."] } });
  const sibling = choiceField([option("Taken", mine.options[0].id)]);
  expect((await s.save([mine, sibling])).status).toBe(400);
  expect(app.db.select().from(profileFieldOption).where(eq(profileFieldOption.id, stolen.id)).get())
    .toMatchObject({ communityId: other.communityId, label: stolen.label });
  expect(app.db.select().from(profileFieldOption).where(eq(profileFieldOption.id, mine.options[0].id)).get())
    .toMatchObject({ communityId: s.communityId, fieldId: mine.id });
});

/** Seeds a member entry directly; member writes arrive with Task 2. */
function seedMember(communityId: string, fieldId: string, optionIds: string[], shared: boolean) {
  const accountId = randomUUID();
  const membershipId = randomUUID();
  app.db.insert(user).values({
    id: accountId, name: "Seed", email: accountId + "@example.test", emailVerified: true, createdAt: new Date(), updatedAt: new Date(),
  }).run();
  app.db.insert(membership).values({
    id: membershipId, communityId, accountId, displayName: "Seeded", role: "member", createdAt: new Date(),
  }).run();
  app.db.insert(profileDateEntry).values({ communityId, membershipId, fieldId, value: null, shared, version: 3 }).run();
  for (const optionId of optionIds) app.db.insert(profileFieldChoice).values({ communityId, membershipId, fieldId, optionId }).run();
  return membershipId;
}
const entryOf = (communityId: string, membershipId: string, fieldId: string) => app.db.select().from(profileDateEntry).where(and(
  eq(profileDateEntry.communityId, communityId), eq(profileDateEntry.membershipId, membershipId), eq(profileDateEntry.fieldId, fieldId),
)).get();
const choicesOf = (communityId: string, membershipId: string) => app.db.select({ optionId: profileFieldChoice.optionId })
  .from(profileFieldChoice).where(and(
    eq(profileFieldChoice.communityId, communityId), eq(profileFieldChoice.membershipId, membershipId),
  )).all().map(({ optionId }) => optionId).sort();

it("choice settings renaming, reordering, and adding options keep choices and publication", async () => {
  const s = await scenario("Choice edit");
  const choice = choiceField();
  expect((await s.save([choice])).status).toBe(200);
  const [host, drive, setup] = choice.options;
  if (!host || !drive || !setup) throw new Error("Missing option");
  const memberId = seedMember(s.communityId, choice.id, [host.id, setup.id], true);
  const edited = { ...choice, options: [setup, { ...host, label: "Can lead" }, drive, option("Can bring food")] };
  const response = await s.save([edited]);
  expect(response.status).toBe(200);
  const saved = (await s.read()).fields[0];
  expect(saved).toMatchObject({ type: "choice", options: edited.options });
  expect(choicesOf(s.communityId, memberId)).toEqual([host.id, setup.id].sort());
  expect(entryOf(s.communityId, memberId, choice.id)).toMatchObject({ shared: true, version: 3 });
});

it("choice settings removing an option drops it, keeps the rest published, and unpublishes a value left empty", async () => {
  const s = await scenario("Choice remove");
  const choice = choiceField();
  expect((await s.save([choice])).status).toBe(200);
  const [host, drive, setup] = choice.options;
  if (!host || !drive || !setup) throw new Error("Missing option");
  const both = seedMember(s.communityId, choice.id, [host.id, drive.id], true);
  const onlyHost = seedMember(s.communityId, choice.id, [host.id], true);
  const untouched = seedMember(s.communityId, choice.id, [setup.id], true);
  const response = await s.save([{ ...choice, options: [drive, setup] }]);
  expect(response.status).toBe(200);
  expect(choicesOf(s.communityId, both)).toEqual([drive.id]);
  expect(choicesOf(s.communityId, onlyHost)).toEqual([]);
  expect(entryOf(s.communityId, both, choice.id)).toMatchObject({ shared: true, version: 4 });
  expect(entryOf(s.communityId, onlyHost, choice.id)).toMatchObject({ shared: false, version: 4 });
  expect(entryOf(s.communityId, untouched, choice.id)).toMatchObject({ shared: true, version: 3 });
  const reused = await s.save([{ ...choice, options: [host, drive, setup] }]);
  expect(reused.status).toBe(200);
  expect(choicesOf(s.communityId, both)).toEqual([drive.id]);
  expect(choicesOf(s.communityId, onlyHost)).toEqual([]);
});

it("choice settings archiving hides and unpublishes values and restoring keeps them as drafts", async () => {
  const s = await scenario("Choice archive");
  const choice = choiceField();
  expect((await s.save([choice])).status).toBe(200);
  const host = choice.options[0];
  if (!host) throw new Error("Missing option");
  const memberId = seedMember(s.communityId, choice.id, [host.id], true);
  expect((await s.save([{ ...choice, archived: true }])).status).toBe(200);
  expect(entryOf(s.communityId, memberId, choice.id)).toMatchObject({ shared: false, version: 4 });
  expect(choicesOf(s.communityId, memberId)).toEqual([host.id]);
  expect((await s.save([choice])).status).toBe(200);
  expect(entryOf(s.communityId, memberId, choice.id)).toMatchObject({ shared: false, version: 4 });
  expect(choicesOf(s.communityId, memberId)).toEqual([host.id]);
});

/** A community with one Choice field and one Date field, a member to write and a viewer to read. */
async function filled(name: string) {
  const s = await scenario(name);
  const choice = choiceField();
  const date = dateField();
  expect((await s.save([choice, date])).status).toBe(200);
  const [host, drive, setup] = choice.options;
  if (!host || !drive || !setup) throw new Error("Missing option");
  const memberId = s.join("member");
  const viewerId = s.join("viewer");
  const body = (optionIds: string[], shared: boolean, expectedVersion = 0, expectedRevision = 1) =>
    ({ expectedRevision, expectedVersion, optionIds, shared });
  return { ...s, choice, date, host, drive, setup, memberId, viewerId, body };
}
const labelsOf = (profile: { fields: { type: string }[] }) => profile.fields.flatMap((field) => "choices" in field ? [field.choices] : []);

it("choice entries save as a draft nobody else can read", async () => {
  const f = await filled("Choice drafts");
  const other = await scenario("Choice drafts elsewhere");
  const otherMemberId = other.join("member");
  expect((await f.write(f.choice.id, f.body([f.host.id], false))).status).toBe(204);
  const own = (await f.me()).fields.find(({ id }) => id === f.choice.id);
  expect(own).toMatchObject({ type: "choice", selectedOptionIds: [f.host.id], shared: false, version: 1 });
  expect((await f.profile(f.memberId, "viewer")).fields).toEqual([]);
  expect((await f.profile(f.memberId, "owner")).fields).toEqual([]);
  expect((await f.me("viewer")).fields.find(({ id }) => id === f.choice.id)).toMatchObject({ selectedOptionIds: [], shared: false, version: 0 });
  expect(JSON.stringify(await f.read())).not.toContain(f.memberId);
  expect((await app.request(f.profilePath(f.memberId, other.communityId), { cookie: owner })).status).toBe(404);
  expect((await app.request(other.profilePath(otherMemberId), { cookie: people.viewer.cookie })).status).toBe(404);
});

it("choice entries publish only when the same save confirms the audience", async () => {
  const f = await filled("Choice publish");
  expect((await f.write(f.choice.id, { expectedRevision: 1, expectedVersion: 0, optionIds: [f.host.id] })).status).toBe(400);
  expect((await f.write(f.choice.id, f.body([f.setup.id, f.host.id], true))).status).toBe(204);
  for (const viewer of ["viewer", "owner"] as const) {
    const read = await f.profile(f.memberId, viewer);
    expect(read.fields).toEqual([{
      id: f.choice.id, name: "Volunteer interests", type: "choice", choices: ["Can host", "Can set up"], audience: "community-members",
    }]);
  }
  expect((await f.me()).fields.find(({ id }) => id === f.choice.id)).toMatchObject({ shared: true, version: 1 });
  expect((await f.write(f.choice.id, f.body([f.host.id, f.drive.id], false, 1))).status).toBe(204);
  expect(labelsOf(await f.profile(f.memberId))).toEqual([]);
  expect((await f.me()).fields.find(({ id }) => id === f.choice.id)).toMatchObject({ shared: false, version: 2 });
  expect((await f.write(f.choice.id, f.body([f.drive.id, f.host.id], true, 2))).status).toBe(204);
  expect(labelsOf(await f.profile(f.memberId))).toEqual([["Can host", "Can drive"]]);
});

it("choice entries accept only this field's options", async () => {
  const f = await filled("Choice options");
  const other = await filled("Choice options elsewhere");
  const second = choiceField([option("Elsewhere")]);
  expect((await f.save([f.choice, f.date, second])).status).toBe(200);
  const rejected = async (json: object) => {
    expect((await f.write(f.choice.id, json)).status).toBe(400);
  };
  const unknown = await f.write(f.choice.id, f.body([randomUUID()], true, 0, 2));
  expect(unknown.status).toBe(400);
  expect(await unknown.json()).toMatchObject({ fieldErrors: { optionIds: ["Choose from the options shown."] } });
  const sibling = second.options[0];
  const foreign = other.choice.options[0];
  if (!sibling || !foreign) throw new Error("Missing option");
  expect((await f.write(f.choice.id, f.body([sibling.id], true, 0, 2))).status).toBe(400);
  expect((await f.write(f.choice.id, f.body([foreign.id], true, 0, 2))).status).toBe(400);
  await rejected(f.body([], true, 0, 2));
  await rejected(f.body(Array.from({ length: 21 }, () => randomUUID()), true, 0, 2));
  await rejected({ ...f.body([f.host.id], true, 0, 2), value: "06-01" });
  await rejected({ ...f.body([f.host.id], true, 0, 2), recipientIds: [] });
  expect((await f.write(f.date.id, { expectedRevision: 2, expectedVersion: 0, optionIds: [f.host.id], shared: false })).status).toBe(400);
  expect(choicesOf(f.communityId, f.memberId)).toEqual([]);
  expect((await f.write(f.choice.id, f.body([f.host.id, f.host.id, f.drive.id], true, 0, 2))).status).toBe(204);
  expect(choicesOf(f.communityId, f.memberId)).toEqual([f.host.id, f.drive.id].sort());
});

it("choice entries reject stale and unavailable writes without publishing", async () => {
  const f = await filled("Choice stale");
  expect((await f.write(f.choice.id, f.body([f.host.id], true))).status).toBe(204);
  const stale = await f.write(f.choice.id, f.body([f.drive.id], true, 0));
  expect(stale.status).toBe(409);
  expect(await stale.json()).toMatchObject({ code: "PROFILE_DATE_ENTRY_STALE" });
  const staleClear = await f.write(f.choice.id, { expectedRevision: 1, expectedVersion: 0 }, "member", "DELETE");
  expect(staleClear.status).toBe(409);
  const renamed = { ...f.choice, options: [{ ...f.host, label: "Can lead" }, f.drive, f.setup] };
  expect((await f.save([renamed, f.date])).status).toBe(200);
  const afterRename = await f.write(f.choice.id, f.body([f.drive.id], true, 1, 1));
  expect(afterRename.status).toBe(409);
  expect(await afterRename.json()).toMatchObject({ code: "PROFILE_DATE_ENTRY_STALE" });
  expect((await f.save([{ ...renamed, archived: true }, f.date])).status).toBe(200);
  const archived = await f.write(f.choice.id, f.body([f.drive.id], true, 2, 3));
  expect(archived.status).toBe(409);
  expect(await archived.json()).toMatchObject({ code: "PROFILE_DATE_ENTRY_UNAVAILABLE" });
  expect(choicesOf(f.communityId, f.memberId)).toEqual([f.host.id]);
  expect(entryOf(f.communityId, f.memberId, f.choice.id)).toMatchObject({ shared: false, version: 2 });
});

it("choice entries clear and cannot be recreated by an earlier save", async () => {
  const f = await filled("Choice clear");
  expect((await f.write(f.choice.id, f.body([f.host.id], true))).status).toBe(204);
  expect((await f.write(f.choice.id, { expectedRevision: 1, expectedVersion: 1 }, "member", "DELETE")).status).toBe(204);
  expect((await f.me()).fields.find(({ id }) => id === f.choice.id)).toMatchObject({ selectedOptionIds: [], shared: false, version: 2 });
  expect(choicesOf(f.communityId, f.memberId)).toEqual([]);
  expect(labelsOf(await f.profile(f.memberId))).toEqual([]);
  expect((await f.write(f.choice.id, f.body([f.host.id], true, 1))).status).toBe(409);
  expect(choicesOf(f.communityId, f.memberId)).toEqual([]);
});

it("choice entries list an archived field's choices privately and let the member delete them", async () => {
  const f = await filled("Choice inactive");
  expect((await f.write(f.choice.id, f.body([f.setup.id, f.host.id], true))).status).toBe(204);
  expect((await f.save([{ ...f.choice, archived: true }, f.date])).status).toBe(200);
  const self = await f.me();
  expect(self.fields.some(({ id }) => id === f.choice.id)).toBe(false);
  expect(self.inactiveEntries).toEqual([{
    id: f.choice.id, name: "Volunteer interests", helpText: "Tick what you like.", type: "choice",
    choices: ["Can host", "Can set up"], version: 2,
  }]);
  expect(labelsOf(await f.profile(f.memberId))).toEqual([]);
  expect((await f.write(f.choice.id, { expectedRevision: 2, expectedVersion: 2 }, "member", "DELETE")).status).toBe(204);
  expect((await f.me()).inactiveEntries).toEqual([]);
});

it("choice entries follow membership", async () => {
  const f = await filled("Choice membership");
  expect((await f.write(f.choice.id, f.body([f.host.id], true))).status).toBe(204);
  const get = (cookie: string) => app.request(f.profilePath(f.memberId), { cookie });
  const setStatus = (id: string, status: "active" | "suspended") =>
    app.db.update(membership).set({ status }).where(eq(membership.id, id)).run();
  setStatus(f.memberId, "suspended");
  expect((await get(people.viewer.cookie)).status).toBe(404);
  expect((await get(owner)).status).toBe(404);
  setStatus(f.memberId, "active");
  expect(labelsOf(await f.profile(f.memberId))).toEqual([["Can host"]]);
  setStatus(f.viewerId, "suspended");
  expect((await get(people.viewer.cookie)).status).toBe(404);
  setStatus(f.viewerId, "active");
  expect((await get(people.outsider.cookie)).status).toBe(404);
  const elsewhere = await scenario("Choice membership elsewhere");
  elsewhere.join("viewer");
  expect((await app.request(f.profilePath(f.memberId, elsewhere.communityId), { cookie: people.viewer.cookie })).status).toBe(404);
  app.db.delete(membership).where(eq(membership.id, f.memberId)).run();
  expect(entryOf(f.communityId, f.memberId, f.choice.id)).toBeUndefined();
  expect(choicesOf(f.communityId, f.memberId)).toEqual([]);
});

it("the database confines choices to one field and community and cascades them", async () => {
  const s = await scenario("Choice database");
  const first = choiceField();
  const second = choiceField();
  expect((await s.save([first, second])).status).toBe(200);
  const hostOne = first.options[0];
  const hostTwo = second.options[0];
  if (!hostOne || !hostTwo) throw new Error("Missing option");
  const memberId = seedMember(s.communityId, first.id, [hostOne.id], true);
  expect(() => app.db.insert(profileFieldChoice).values({
    communityId: s.communityId, membershipId: memberId, fieldId: first.id, optionId: hostTwo.id,
  }).run()).toThrow();
  expect(() => app.db.insert(profileFieldChoice).values({
    communityId: randomUUID(), membershipId: memberId, fieldId: first.id, optionId: hostOne.id,
  }).run()).toThrow();
  app.db.delete(profileDateEntry).where(eq(profileDateEntry.membershipId, memberId)).run();
  expect(choicesOf(s.communityId, memberId)).toEqual([]);
});

it("choice migration preserves existing fields, values, sharing choices, and grants", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-choice-migration-"));
  const path = join(directory, "before-choices.sqlite");
  const ids = {
    account: randomUUID(), other: randomUUID(), community: randomUUID(), sharer: randomUUID(), recipient: randomUUID(),
    section: randomUUID(), field: randomUUID(),
  };
  try {
    const sqlite = new Sqlite(path);
    try {
      sqlite.pragma("foreign_keys = ON");
      sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
      const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
      const prior = readMigrationFiles({ migrationsFolder: "apps/api/migrations" }).slice(0, 21);
      for (const migration of prior) {
        for (const statement of migration.sql) sqlite.exec(statement);
        record.run(migration.hash, migration.folderMillis);
      }
      for (const [id, email] of [[ids.account, "a"], [ids.other, "b"]] as const) {
        sqlite.prepare("INSERT INTO user (id, name, email, created_at, updated_at) VALUES (?, 'Member', ?, 0, 0)")
          .run(id, email + "@example.test");
      }
      sqlite.prepare(`INSERT INTO community (id, slug, name, purpose, guidelines, theme, created_at)
        VALUES (?, 'older', 'Older', 'Spend time together', 'Be kind', 'grove', 0)`).run(ids.community);
      for (const [id, account] of [[ids.sharer, ids.account], [ids.recipient, ids.other]] as const) {
        sqlite.prepare(`INSERT INTO membership (id, community_id, account_id, display_name, role, created_at)
          VALUES (?, ?, ?, 'Member', 'member', 0)`).run(id, ids.community, account);
      }
      sqlite.prepare("INSERT INTO profile_date_settings (community_id, revision) VALUES (?, 4)").run(ids.community);
      sqlite.prepare("INSERT INTO profile_date_section (id, community_id, name, position) VALUES (?, ?, 'Dates', 0)")
        .run(ids.section, ids.community);
      sqlite.prepare(`INSERT INTO profile_date_field (id, community_id, section_id, name, help_text, format, archived, sharing, position)
        VALUES (?, ?, ?, 'Birthday', '', 'month-day', 0, 'selected-or-community', 0)`).run(ids.field, ids.community, ids.section);
      sqlite.prepare(`INSERT INTO profile_date_entry (community_id, membership_id, field_id, value, shared, version)
        VALUES (?, ?, ?, '06-01', 1, 3)`).run(ids.community, ids.sharer, ids.field);
      sqlite.prepare(`INSERT INTO profile_date_grant (community_id, membership_id, field_id, recipient_id)
        VALUES (?, ?, ?, ?)`).run(ids.community, ids.sharer, ids.field, ids.recipient);
    } finally {
      sqlite.close();
    }
    const upgraded = openDatabase(path);
    try {
      expect(upgraded.db.select().from(profileDateField).where(eq(profileDateField.id, ids.field)).get()).toEqual({
        id: ids.field, communityId: ids.community, sectionId: ids.section, name: "Birthday", helpText: "", format: "month-day",
        archived: false, required: false, sharing: "selected-or-community", position: 0, type: "date",
      });
      expect(upgraded.db.select().from(profileDateEntry).all()).toEqual([{
        communityId: ids.community, membershipId: ids.sharer, fieldId: ids.field, value: "06-01", shared: true, version: 3,
      }]);
      expect(upgraded.db.select().from(profileDateGrant).all()).toEqual([{
        communityId: ids.community, membershipId: ids.sharer, fieldId: ids.field, recipientId: ids.recipient,
      }]);
      expect(upgraded.db.select().from(profileFieldOption).all()).toEqual([]);
      expect(upgraded.db.select().from(profileFieldChoice).all()).toEqual([]);
    } finally {
      upgraded.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
