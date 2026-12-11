import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { eq } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { profileDateSettingsSchema, selfProfileDatesSchema } from "../../../../libs/contracts/src/profile-dates.js";
import { openDatabase } from "../db/database.js";
import { community, membership, profileDateEntry, profileDateField, profileDateSection, profileDateSettings, user } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let owner: string;
let member: string;
let memberAccountId: string;
let communityId: string;
let otherCommunityId: string;

async function createCommunity(name: string) {
  const response = await app.request("/api/communities", {
    cookie: owner, headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Spend time together", guidelines: "Be kind", displayName: "Organizer", theme: "grove" },
  });
  expect(response.status).toBe(201);
  return communitySchema.parse(await response.json()).id;
}

function addMember(id: string, displayName = "Community member") {
  const membershipId = randomUUID();
  app.db.insert(membership).values({
    id: membershipId, communityId: id, accountId: memberAccountId, displayName, role: "member", createdAt: new Date(),
  }).run();
  return membershipId;
}

beforeAll(async () => {
  app = await openTestApp();
  const ownerEmail = "profile-dates-owner@example.test";
  const memberEmail = "profile-dates-member@example.test";
  await app.register(ownerEmail);
  await app.register(memberEmail);
  owner = await app.signIn(ownerEmail);
  member = await app.signIn(memberEmail);

  communityId = await createCommunity("Profile Dates community");
  otherCommunityId = await createCommunity("Another Profile Dates community");
  const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, memberEmail)).get();
  if (!account) throw new Error("Missing fixture account");
  memberAccountId = account.id;
  addMember(communityId);
});

const mePath = (id: string) => "/api/communities/" + id + "/profile-dates/me";
const sharedPath = (id: string, membershipId: string) => "/api/communities/" + id + "/members/" + membershipId + "/profile";
const memberProfile = (id: string) => app.request(mePath(id), { cookie: member });
const sharedProfile = (id: string, membershipId: string, cookie = owner) => app.request(sharedPath(id, membershipId), { cookie });

async function ownEntry(id: string, fieldId: string) {
  const response = await memberProfile(id);
  expect(response.status).toBe(200);
  return selfProfileDatesSchema.parse(await response.json()).fields.find((field) => field.id === fieldId);
}

async function memberDates(name: string) {
  const id = await createCommunity(name);
  const membershipId = addMember(id);
  const birthday = { id: randomUUID(), name: "Birthday", format: "month-day", helpText: "", archived: false };
  const milestone = { id: randomUUID(), name: "Milestone", format: "full-date", helpText: "Personal milestone", archived: false };
  const visibleGroup = { id: randomUUID(), name: "About me", fieldIds: [], subsections: [
    { id: randomUUID(), name: "Celebrations", fieldIds: [birthday.id] },
  ] };
  const privateGroup = { id: randomUUID(), name: "Private heading", fieldIds: [milestone.id], subsections: [] };
  const layout = { fieldIds: [], sections: [visibleGroup, privateGroup] };
  const fields = [birthday, milestone];
  async function settings(expectedRevision: number, mode = "member-controlled", archiveBirthday = false) {
    const response = await put({
      expectedRevision, mode,
      fields: archiveBirthday ? [{ ...birthday, archived: true }, milestone] : fields,
      layout: archiveBirthday ? { fieldIds: [], sections: [privateGroup] } : layout,
    }, id);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ revision: expectedRevision + 1, mode });
  }
  return { id, membershipId, birthday, milestone, layout, visibleGroup, settings };
}

function mutateEntry(id: string, fieldId: string, json: object, method = "PUT", cookie = member) {
  return app.request(mePath(id) + "/" + fieldId, { cookie, method, json });
}

it("member entries validate calendar dates and expose only explicitly shared dates and their headings", async () => {
  const { id, membershipId, birthday, milestone, layout, visibleGroup, settings } = await memberDates("Calendar profiles");
  const initial = await memberProfile(id);
  expect(initial.status).toBe(200);
  expect(await initial.json()).toEqual({
    membershipId, displayName: "Community member", mode: "off", revision: 0, fields: [], layout: emptyLayout, inactiveEntries: [],
  });
  const emptyShared = { displayName: "Community member", fields: [], layout: emptyLayout };
  const initialShared = await sharedProfile(id, membershipId);
  expect(initialShared.status).toBe(200);
  expect(await initialShared.json()).toEqual(emptyShared);
  await settings(0);
  expect(await (await memberProfile(id)).json()).toMatchObject({ layout });

  const version = { expectedRevision: 1, expectedVersion: 0 };
  for (const [fieldId, value] of [
    [birthday.id, "2000-02-29"], [birthday.id, "02-30"], [birthday.id, "2-29"],
    [milestone.id, "02-29"], [milestone.id, "2100-02-29"], [milestone.id, "2040-02-30"],
    [milestone.id, "0000-01-01"], [milestone.id, "2040-01-01T00:00:00Z"],
  ] as const) {
    const invalid = await mutateEntry(id, fieldId, { ...version, value });
    expect(invalid.status).toBe(400);
    expect(JSON.stringify(await invalid.json())).not.toContain(value);
  }
  expect((await mutateEntry(id, birthday.id, { ...version, value: "02-29", shared: true })).status).toBe(204);
  expect((await mutateEntry(id, milestone.id, { ...version, value: "2096-02-29" })).status).toBe(204);
  const shared = await sharedProfile(id, membershipId);
  expect(await shared.json()).toEqual({
    displayName: "Community member",
    fields: [{ id: birthday.id, name: "Birthday", format: "month-day", value: "02-29" }],
    layout: { fieldIds: [], sections: [visibleGroup] },
  });
  const admin = await app.request(settingsPath(id), { cookie: owner });
  expect(JSON.stringify(await admin.json())).not.toMatch(/02-29|2096|membershipId/);
  expect((await mutateEntry(id, birthday.id, { ...version, expectedVersion: 1, value: "03-01" })).status).toBe(204);
  expect(await (await sharedProfile(id, membershipId)).json()).toEqual(emptyShared);
  expect((await mutateEntry(id, birthday.id, { ...version, expectedVersion: 2, value: "03-02", shared: true })).status).toBe(204);
  expect(await (await sharedProfile(id, membershipId)).json()).toMatchObject({ fields: [{ id: birthday.id, value: "03-02" }] });
});

it("member entries stay private after restoration and reject stale edits and clears", async () => {
  const { id, membershipId, birthday, settings } = await memberDates("Profile sharing versions");
  expect((await memberProfile(id)).status).toBe(200);
  await settings(0);
  const original = { expectedRevision: 1, expectedVersion: 0, value: "03-01", shared: true };
  const competing = await Promise.all([mutateEntry(id, birthday.id, original), mutateEntry(id, birthday.id, original)]);
  expect(competing.map(({ status }) => status).sort()).toEqual([204, 409]);
  await settings(1, "off");
  expect(await (await sharedProfile(id, membershipId)).json()).toMatchObject({ fields: [], layout: emptyLayout });
  expect(await (await memberProfile(id)).json()).toMatchObject({
    fields: [], layout: emptyLayout, inactiveEntries: [{ id: birthday.id, value: "03-01", version: 2 }],
  });
  await settings(2);
  const fresh = { ...original, expectedRevision: 3, expectedVersion: 2 };
  expect((await mutateEntry(id, birthday.id, { ...fresh, expectedRevision: 1 })).status).toBe(409);
  expect(await ownEntry(id, birthday.id)).toMatchObject({ value: "03-01", shared: false, version: 2 });
  expect((await mutateEntry(id, birthday.id, fresh)).status).toBe(204);
  await settings(3, "member-controlled", true);
  expect((await mutateEntry(id, birthday.id, { ...fresh, expectedRevision: 4, expectedVersion: 4 })).status).toBe(409);
  expect(await (await sharedProfile(id, membershipId)).json()).toMatchObject({ fields: [], layout: emptyLayout });
  await settings(4);
  expect((await mutateEntry(id, birthday.id, { ...fresh, expectedRevision: 3, expectedVersion: 4 })).status).toBe(409);
  expect(await (await sharedProfile(id, membershipId)).json()).toMatchObject({ fields: [], layout: emptyLayout });
  await settings(5, "member-controlled", true);
  const clear = { expectedRevision: 6, expectedVersion: 4 };
  expect((await mutateEntry(id, birthday.id, { ...clear, expectedRevision: 5 }, "DELETE")).status).toBe(409);
  expect((await mutateEntry(id, birthday.id, { ...clear, expectedVersion: 3 }, "DELETE")).status).toBe(409);
  expect((await mutateEntry(id, birthday.id, clear, "DELETE")).status).toBe(204);
  expect(await (await memberProfile(id)).json()).toMatchObject({ inactiveEntries: [] });
  await settings(6);
  expect((await mutateEntry(id, birthday.id, { ...original, expectedRevision: 7 })).status).toBe(409);
  expect(await ownEntry(id, birthday.id)).toMatchObject({ value: null, shared: false, version: 5 });
});

it("private-only dates clear active and suspended sharing choices within one community", async () => {
  const first = await memberDates("Private-only dates");
  const second = await memberDates("Community with sharing");
  await first.settings(0);
  await second.settings(0);
  const share = { expectedRevision: 1, expectedVersion: 0, value: "04-01", shared: true };
  expect((await mutateEntry(first.id, first.birthday.id, share)).status).toBe(204);
  expect((await mutateEntry(second.id, second.birthday.id, share)).status).toBe(204);
  const organizer = app.db.select({ id: membership.id }).from(membership)
    .where(eq(membership.communityId, first.id)).all().find(({ id }) => id !== first.membershipId);
  if (!organizer) throw new Error("Missing organizer");
  expect((await mutateEntry(first.id, first.birthday.id, share, "PUT", owner)).status).toBe(204);
  expect(await (await sharedProfile(first.id, first.membershipId)).json()).toMatchObject({ fields: [{ value: "04-01" }] });

  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, first.membershipId)).run();
  const settings = {
    expectedRevision: 1, mode: "private-only", fields: [first.birthday, first.milestone], layout: first.layout,
  };
  expect((await put(settings, first.id)).status).toBe(200);
  expect(await (await sharedProfile(first.id, organizer.id)).json()).toMatchObject({ fields: [], layout: emptyLayout });
  expect(await (await sharedProfile(second.id, second.membershipId)).json()).toMatchObject({ fields: [{ value: "04-01" }] });

  app.db.update(membership).set({ status: "active" }).where(eq(membership.id, first.membershipId)).run();
  expect(await (await memberProfile(first.id)).json()).toMatchObject({ mode: "private-only", revision: 2, layout: first.layout });
  expect(await ownEntry(first.id, first.birthday.id)).toMatchObject({ shared: false, value: "04-01", version: 2 });
  const edit = { ...share, expectedRevision: 2, expectedVersion: 2, value: "05-01" };
  expect((await mutateEntry(first.id, first.birthday.id, edit)).status).toBe(409);
  expect((await mutateEntry(first.id, first.birthday.id, { ...edit, shared: false })).status).toBe(204);

  expect((await put({ ...settings, expectedRevision: 2, mode: "member-controlled" }, first.id)).status).toBe(200);
  expect(await (await sharedProfile(first.id, first.membershipId)).json()).toMatchObject({ fields: [], layout: emptyLayout });
  expect(await (await sharedProfile(first.id, organizer.id)).json()).toMatchObject({ fields: [], layout: emptyLayout });
  expect(await ownEntry(first.id, first.birthday.id)).toMatchObject({ shared: false, value: "05-01", version: 3 });
  const optIn = { ...edit, expectedVersion: 3 };
  expect((await mutateEntry(first.id, first.birthday.id, optIn)).status).toBe(409);
  expect((await mutateEntry(first.id, first.birthday.id, { ...optIn, expectedRevision: 3 })).status).toBe(204);
  expect(await (await sharedProfile(first.id, first.membershipId)).json()).toMatchObject({ fields: [{ value: "05-01" }] });
});

it("member entries stay scoped to the active membership and cascade when it is deleted", async () => {
  const first = await memberDates("Scoped member dates");
  const second = await memberDates("Separate member dates");
  expect((await memberProfile(first.id)).status).toBe(200);
  await first.settings(0);
  await second.settings(0);
  const input = { expectedRevision: 1, expectedVersion: 0, value: "04-01", shared: true };
  expect((await mutateEntry(first.id, second.birthday.id, input)).status).toBe(404);
  expect((await mutateEntry(first.id, first.birthday.id, { ...input, membershipId: second.membershipId })).status).toBe(400);
  expect((await mutateEntry(first.id, first.birthday.id, input)).status).toBe(204);
  expect((await sharedProfile(second.id, first.membershipId)).status).toBe(404);
  expect(await (await sharedProfile(second.id, second.membershipId)).json()).toMatchObject({ fields: [], layout: emptyLayout });
  expect(await (await app.request(mePath(first.id), { cookie: owner })).json()).toMatchObject({ fields: [{ value: null }, { value: null }] });
  expect(await ownEntry(second.id, second.birthday.id)).toMatchObject({ value: null, shared: false, version: 0 });
  expect((await mutateEntry(second.id, second.birthday.id, { ...input, value: "05-01" })).status).toBe(204);

  app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, first.membershipId)).run();
  expect((await memberProfile(first.id)).status).toBe(404);
  expect((await mutateEntry(first.id, first.birthday.id, { ...input, expectedVersion: 1 })).status).toBe(404);
  expect((await mutateEntry(first.id, first.birthday.id, { expectedRevision: 1, expectedVersion: 1 }, "DELETE")).status).toBe(404);
  expect((await sharedProfile(first.id, first.membershipId)).status).toBe(404);
  const organizer = app.db.select({ id: membership.id }).from(membership)
    .where(eq(membership.communityId, first.id)).all().find(({ id }) => id !== first.membershipId);
  if (!organizer) throw new Error("Missing organizer");
  expect((await sharedProfile(first.id, organizer.id)).status).toBe(200);
  expect((await sharedProfile(first.id, organizer.id, member)).status).toBe(404);

  await first.settings(1, "off", true);
  const stored = () => app.db.select().from(profileDateEntry).where(eq(profileDateEntry.membershipId, first.membershipId)).all();
  expect(stored()).toMatchObject([{ value: "04-01", shared: false }]);
  app.db.delete(membership).where(eq(membership.id, first.membershipId)).run();
  expect(stored()).toEqual([]);
  expect(await ownEntry(second.id, second.birthday.id)).toMatchObject({ value: "05-01", shared: true });
});

afterAll(async () => app?.close());

const settingsPath = (id = communityId) => "/api/communities/" + id + "/profile-dates/settings";
const emptyLayout = { fieldIds: [], sections: [] };

function put(json: object, id = communityId, cookie = owner) {
  return app.request(settingsPath(id), { method: "PUT", cookie, json });
}

it("owner settings start disabled and atomically preserve field identities when flattening and archiving", async () => {
  const initial = await app.request(settingsPath(), { cookie: owner });
  expect(initial.status).toBe(200);
  expect(await initial.json()).toEqual({ mode: "off", revision: 0, fields: [], layout: emptyLayout });
  expect((await app.request(settingsPath())).status).toBe(401);
  expect((await app.request(settingsPath(), { cookie: member })).status).toBe(404);
  expect((await put({ mode: "member-controlled", expectedRevision: 0, fields: [], layout: emptyLayout }, communityId, member)).status).toBe(404);

  const birthday = { id: randomUUID(), name: "Birthday", format: "month-day", helpText: "", archived: false };
  const soberDate = { id: randomUUID(), name: "Sober Date", format: "full-date", helpText: "Optional", archived: false };
  const firstMeeting = { ...soberDate, id: randomUUID(), name: "First Meeting" };
  const fields = [birthday, soberDate, firstMeeting];
  const inner = { id: randomUUID(), name: "Milestones", fieldIds: [firstMeeting.id] };
  const section = { id: randomUUID(), name: "About me", fieldIds: [soberDate.id], subsections: [inner] };
  const layout = { fieldIds: [birthday.id], sections: [section] };
  const enable = { mode: "member-controlled", expectedRevision: 0, fields, layout };
  const concurrent = await Promise.all([put(enable), put(enable)]);
  expect(concurrent.map(({ status }) => status).sort()).toEqual([200, 409]);
  const first = concurrent.find(({ ok }) => ok);
  expect(await first?.json()).toMatchObject({ mode: "member-controlled", revision: 1, layout });
  expect((await put(enable, otherCommunityId)).status).toBe(400);
  expect((await put({ ...enable, fields: [], layout: { ...emptyLayout, sections: [{ ...section, fieldIds: [], subsections: [] }] } }, otherCommunityId)).status).toBe(400);

  for (const invalid of [
    { ...enable, mode: "public" },
    { ...enable, fields: [{ ...birthday, name: " " }, soberDate, firstMeeting] },
    { ...enable, fields: [{ ...birthday, helpText: "x".repeat(1_000) }, soberDate, firstMeeting] },
    { ...enable, fields: [{ ...birthday, format: "full-date" }, soberDate, firstMeeting] },
    { ...enable, layout: { ...layout, fieldIds: [soberDate.id] } },
    { ...enable, layout: { ...layout, fieldIds: [randomUUID()] } },
    { ...enable, layout: { ...layout, sections: [{ ...section, subsections: [{ ...inner, subsections: [inner] }] }] } },
    { ...enable, fields: [birthday, soberDate], layout: { fieldIds: [birthday.id, soberDate.id], sections: [] } },
  ]) {
    expect((await put({ ...invalid, expectedRevision: 1 })).status).toBe(400);
  }

  const renamedBirthday = { ...birthday, name: " Date of birth " };
  const renamed = [renamedBirthday, soberDate, firstMeeting];
  const withoutSubsection = { ...layout, sections: [{ ...section, fieldIds: [soberDate.id, firstMeeting.id], subsections: [] }] };
  const flattened = { fieldIds: [birthday.id, soberDate.id, firstMeeting.id], sections: [] };
  const archived = { fieldIds: [birthday.id, firstMeeting.id], sections: [] };
  for (const [index, [nextFields, nextLayout]] of [
    [renamed, withoutSubsection],
    [renamed, flattened],
    [[renamedBirthday, { ...soberDate, archived: true }, firstMeeting], archived],
    [renamed, flattened],
  ].entries()) {
    const response = await put({ mode: "member-controlled", expectedRevision: index + 1, fields: nextFields, layout: nextLayout });
    expect(response.status).toBe(200);
    const saved = profileDateSettingsSchema.parse(await response.json());
    expect(saved).toMatchObject({ revision: index + 2, layout: nextLayout });
    expect(saved.fields).toContainEqual({ ...birthday, name: "Date of birth" });
  }

  const after = await app.request(settingsPath(), { cookie: owner });
  const persisted = profileDateSettingsSchema.parse(await after.json());
  expect(persisted).toMatchObject({ mode: "member-controlled", revision: 5, layout: flattened });
  expect(persisted.fields).toHaveLength(3);
  for (const field of [{ ...birthday, name: "Date of birth" }, soberDate, firstMeeting]) {
    expect(persisted.fields).toContainEqual(field);
  }
  expect(await (await app.request(settingsPath(otherCommunityId), { cookie: owner })).json()).toEqual({
    mode: "off", revision: 0, fields: [], layout: emptyLayout,
  });
});

it("owner settings migration preserves an existing community without creating a settings row", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-profile-dates-"));
  const path = join(directory, "before-profile-dates.sqlite");
  const existingId = randomUUID();
  try {
    const sqlite = new Sqlite(path);
    try {
      sqlite.pragma("foreign_keys = ON");
      sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
      const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
      const prior = readMigrationFiles({ migrationsFolder: "apps/api/migrations" }).slice(0, 6);
      for (const migration of prior) {
        for (const statement of migration.sql) sqlite.exec(statement);
        record.run(migration.hash, migration.folderMillis);
      }
      sqlite.prepare(`INSERT INTO community (id, slug, name, purpose, guidelines, theme, created_at)
        VALUES (?, 'older-community', 'Older community', 'Spend time together', 'Be kind', 'grove', ?)`).run(existingId, Date.now());
    } finally {
      sqlite.close();
    }
    const upgraded = openDatabase(path);
    try {
      expect(upgraded.db.select().from(community).where(eq(community.id, existingId)).get()).toMatchObject({
        slug: "older-community", name: "Older community",
      });
      expect(upgraded.db.select().from(profileDateSettings).all()).toEqual([]);
    } finally {
      upgraded.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("privacy mode migration preserves legacy settings, layouts, and saved dates", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-date-modes-"));
  const path = join(directory, "before-date-modes.sqlite");
  const enabledId = randomUUID();
  const disabledId = randomUUID();
  const accountId = randomUUID();
  const membershipId = randomUUID();
  const sectionId = randomUUID();
  const fieldId = randomUUID();
  try {
    const sqlite = new Sqlite(path);
    try {
      sqlite.pragma("foreign_keys = ON");
      sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
      const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
      const prior = readMigrationFiles({ migrationsFolder: "apps/api/migrations" }).slice(0, 10);
      for (const migration of prior) {
        for (const statement of migration.sql) sqlite.exec(statement);
        record.run(migration.hash, migration.folderMillis);
      }
      const insertCommunity = sqlite.prepare(`INSERT INTO community (id, slug, name, purpose, guidelines, theme, created_at)
        VALUES (?, ?, 'Older community', 'Spend time together', 'Be kind', 'grove', 0)`);
      insertCommunity.run(enabledId, "older-sharing");
      insertCommunity.run(disabledId, "older-disabled");
      sqlite.prepare("INSERT INTO profile_date_settings (community_id, enabled, revision) VALUES (?, 1, 4), (?, 0, 7)")
        .run(enabledId, disabledId);
      sqlite.prepare("INSERT INTO user (id, name, email, created_at, updated_at) VALUES (?, 'Member', 'older@example.test', 0, 0)")
        .run(accountId);
      sqlite.prepare(`INSERT INTO membership (id, community_id, account_id, display_name, role, created_at)
        VALUES (?, ?, ?, 'Member', 'member', 0)`).run(membershipId, enabledId, accountId);
      sqlite.prepare("INSERT INTO profile_date_section (id, community_id, name, position) VALUES (?, ?, 'Dates', 0)")
        .run(sectionId, enabledId);
      sqlite.prepare(`INSERT INTO profile_date_field (id, community_id, section_id, name, help_text, format, archived, position)
        VALUES (?, ?, ?, 'Birthday', '', 'month-day', 0, 0)`).run(fieldId, enabledId, sectionId);
      sqlite.prepare(`INSERT INTO profile_date_entry (community_id, membership_id, field_id, value, shared, version)
        VALUES (?, ?, ?, '06-01', 1, 3)`).run(enabledId, membershipId, fieldId);
    } finally {
      sqlite.close();
    }
    const upgraded = openDatabase(path);
    try {
      expect(upgraded.db.select().from(profileDateSettings).all()).toEqual(expect.arrayContaining([
        { communityId: enabledId, mode: "member-controlled", revision: 4 },
        { communityId: disabledId, mode: "off", revision: 7 },
      ]));
      expect(upgraded.db.select().from(profileDateSection).all()).toMatchObject([{ id: sectionId, communityId: enabledId }]);
      expect(upgraded.db.select().from(profileDateField).all()).toMatchObject([{ id: fieldId, communityId: enabledId, sectionId }]);
      expect(upgraded.db.select().from(profileDateEntry).all()).toEqual([
        { communityId: enabledId, membershipId, fieldId, value: "06-01", shared: true, version: 3 },
      ]);
    } finally {
      upgraded.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
