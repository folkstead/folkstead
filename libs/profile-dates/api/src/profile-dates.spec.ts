import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { eq } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { afterAll, beforeAll, expect, it } from "vitest";
import { profileDateSettingsSchema, selfProfileDatesSchema, sharedMemberProfileSchema } from "#profile-dates/contracts";
import { openDatabase } from "#platform/api";
import * as platformSchema from "#platform/api/schema";
import { profileDateEntry, profileDateField, profileDateSection, profileDateSettings } from "./schema.js";
import { openFeatureTestApp } from "#platform/api-testing";
import { community, membership, user } from "#platform/api/schema";
import type { FeatureTestApp } from "#platform/api-testing";
import { ProfileDatesModule } from "./profile-dates.module.js";

let app: FeatureTestApp;
let owner: string;
let ownerAccountId: string;
let member: string;
let memberAccountId: string;
let communityId: string;
let otherCommunityId: string;

function createCommunity(name: string) {
  return app.createCommunity(ownerAccountId, name, "Organizer");
}

function addMember(id: string, displayName = "Community member") {
  const membershipId = randomUUID();
  app.db.insert(membership).values({
    id: membershipId, communityId: id, accountId: memberAccountId, displayName, role: "member", createdAt: new Date("2025-05-15T12:00:00Z"),
  }).run();
  return membershipId;
}

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => [ProfileDatesModule.register(db, auth)]);
  const ownerEmail = "profile-dates-owner@example.test";
  const memberEmail = "profile-dates-member@example.test";
  ownerAccountId = app.register(ownerEmail);
  app.register(memberEmail);
  owner = app.signIn(ownerEmail);
  member = app.signIn(memberEmail);

  communityId = createCommunity("Profile Dates community");
  otherCommunityId = createCommunity("Another Profile Dates community");
  const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, memberEmail)).get();
  if (!account) throw new Error("Missing fixture account");
  memberAccountId = account.id;
  addMember(communityId);
});

const mePath = (id: string) => "/api/communities/" + id + "/profile-dates/me";
const memberChooses = "member-chooses";
const sharedPath = (id: string, membershipId: string) => "/api/communities/" + id + "/members/" + membershipId + "/profile";
const memberProfile = (id: string) => app.request(mePath(id), { cookie: member });
const sharedProfile = (id: string, membershipId: string, cookie = owner) => app.request(sharedPath(id, membershipId), { cookie });

it("shares only the community-local join month, independently for each active membership", async () => {
  const west = createCommunity("West coast");
  const east = createCommunity("East coast");
  app.db.update(community).set({ timeZone: "America/Los_Angeles" }).where(eq(community.id, west)).run();
  app.db.update(community).set({ timeZone: "America/New_York" }).where(eq(community.id, east)).run();
  const westId = addMember(west, "West name");
  const eastId = addMember(east, "East name");
  app.db.update(membership).set({ createdAt: new Date("2026-04-01T05:00:00Z") }).where(eq(membership.id, westId)).run();
  app.db.update(membership).set({ createdAt: new Date("2025-06-10T08:00:00Z") }).where(eq(membership.id, eastId)).run();
  const path = "/api/communities/" + west + "/member-since-sharing/me";
  const save = (json: object, cookie = member) => app.request(path, { cookie, method: "PUT", json });
  const hide = { shown: false, expectedShown: true };
  const base = { displayName: "West name", photoVersion: null, owner: false, badges: [], fields: [], layout: emptyLayout };
  const viewerEmail = "profile-since-viewer@example.test";
  const viewerId = app.register(viewerEmail);
  const viewer = app.signIn(viewerEmail);
  expect((await sharedProfile(west, westId, viewer)).status).toBe(404);
  expect((await save(hide, viewer)).status).toBe(404);
  const viewerMembership = randomUUID();
  app.db.insert(membership).values({
    id: viewerMembership, communityId: west, accountId: viewerId, displayName: "Viewer", role: "member", createdAt: new Date(),
  }).run();
  for (const cookie of [member, viewer, owner]) {
    expect(await (await sharedProfile(west, westId, cookie)).json()).toEqual({ ...base, isViewer: cookie === member, memberSince: "2026-03" });
  }
  expect(await (await app.request(path, { cookie: member })).json()).toEqual({ shown: true });
  expect((await save({ ...hide, membershipId: eastId })).status).toBe(400);
  expect(await (await save(hide)).json()).toEqual({ shown: false });
  expect((await save(hide)).status).toBe(409);
  app.db.update(membership).set({ role: "admin" }).where(eq(membership.id, viewerMembership)).run();
  for (const cookie of [member, viewer, owner]) {
    expect(await (await sharedProfile(west, westId, cookie)).json()).toEqual({ ...base, isViewer: cookie === member });
  }
  expect(await (await sharedProfile(east, eastId)).json()).toMatchObject({ displayName: "East name", memberSince: "2025-06" });
  expect((await sharedProfile(west, eastId)).status).toBe(404);
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, westId)).run();
  expect((await sharedProfile(west, westId)).status).toBe(404);
  expect((await sharedProfile(west, viewerMembership, member)).status).toBe(404);
  expect((await app.request(path, { cookie: member })).status).toBe(404);
  expect((await save({ shown: true, expectedShown: false })).status).toBe(404);
  app.db.update(membership).set({ status: "active" }).where(eq(membership.id, westId)).run();
  expect(await (await app.request(path, { cookie: member })).json()).toEqual({ shown: false });
  expect((await save({ shown: true, expectedShown: false })).status).toBe(200);
  expect(await (await sharedProfile(west, westId)).json()).toEqual({ ...base, isViewer: false, memberSince: "2026-03" });
});

async function ownEntry(id: string, fieldId: string) {
  const response = await memberProfile(id);
  expect(response.status).toBe(200);
  return selfProfileDatesSchema.parse(await response.json()).fields.find((field) => field.id === fieldId);
}

function memberDates(name: string) {
  const id = createCommunity(name);
  const membershipId = addMember(id);
  const birthday = { id: randomUUID(), name: "Birthday", type: "date", format: "month-day", helpText: "", archived: false, sharing: memberChooses };
  const milestone = { id: randomUUID(), name: "Milestone", type: "date", format: "full-date", helpText: "Personal milestone", archived: false,
    sharing: memberChooses };
  const visibleGroup = { id: randomUUID(), name: "About me", icon: null, fieldIds: [], subsections: [
    { id: randomUUID(), name: "Celebrations", fieldIds: [birthday.id] },
  ] };
  const privateGroup = { id: randomUUID(), name: "Private heading", icon: null, fieldIds: [milestone.id], subsections: [] };
  const layout = { sections: [visibleGroup, privateGroup] };
  const archivedLayout = { sections: [{ id: randomUUID(), name: "Dates", icon: null, fieldIds: [], subsections: [] }] };
  const fields = [birthday, milestone];
  async function settings(expectedRevision: number, archive: "birthday" | "all" | "none" = "none") {
    const response = await put({
      expectedRevision,
      fields: fields.map((field) => ({
        ...field, archived: archive === "all" || (archive === "birthday" && field.id === birthday.id),
      })),
      layout: archive === "all" ? archivedLayout : archive === "birthday" ? { sections: [privateGroup] } : layout,
    }, id);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ revision: expectedRevision + 1 });
  }
  return { id, membershipId, birthday, milestone, layout, visibleGroup, settings };
}

function mutateEntry(id: string, fieldId: string, json: object, method = "PUT", cookie = member) {
  return app.request(mePath(id) + "/" + fieldId, { cookie, method, json });
}

it("member entries validate calendar dates and expose only explicitly shared dates and their headings", async () => {
  const { id, membershipId, birthday, milestone, layout, visibleGroup, settings } = memberDates("Calendar profiles");
  const initial = await memberProfile(id);
  expect(initial.status).toBe(200);
  expect(await initial.json()).toEqual({
    membershipId, displayName: "Community member", photoVersion: null, revision: 0, fields: [], layout: emptyLayout, inactiveEntries: [], celebration: null,
  });
  const emptyShared = { memberSince: "2025-05", displayName: "Community member", photoVersion: null, isViewer: false, owner: false, badges: [], fields: [], layout: emptyLayout };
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
    ...emptyShared,
    fields: [{ id: birthday.id, name: "Birthday", type: "date", format: "month-day", value: "02-29", audience: "community-members" }],
    layout: { sections: [visibleGroup] },
  });
  const admin = await app.request(settingsPath(id), { cookie: owner });
  expect(JSON.stringify(await admin.json())).not.toMatch(/02-29|2096|membershipId/);
  expect((await mutateEntry(id, birthday.id, { ...version, expectedVersion: 1, value: "03-01" })).status).toBe(204);
  expect(await (await sharedProfile(id, membershipId)).json()).toEqual(emptyShared);
  expect((await mutateEntry(id, birthday.id, { ...version, expectedVersion: 2, value: "03-02", shared: true })).status).toBe(204);
  expect(await (await sharedProfile(id, membershipId)).json()).toMatchObject({ fields: [{ id: birthday.id, value: "03-02" }] });
});

it("member entries stay private after restoration and reject stale edits and clears", async () => {
  const { id, membershipId, birthday, settings } = memberDates("Profile sharing versions");
  expect((await memberProfile(id)).status).toBe(200);
  await settings(0);
  const original = { expectedRevision: 1, expectedVersion: 0, value: "03-01", shared: true };
  const competing = await Promise.all([mutateEntry(id, birthday.id, original), mutateEntry(id, birthday.id, original)]);
  expect(competing.map(({ status }) => status).sort()).toEqual([204, 409]);
  await settings(1, "all");
  expect(await (await sharedProfile(id, membershipId)).json()).toMatchObject({ fields: [], layout: emptyLayout });
  expect(await (await memberProfile(id)).json()).toMatchObject({
    fields: [], layout: emptyLayout, inactiveEntries: [{ id: birthday.id, value: "03-01", version: 2 }],
  });
  await settings(2);
  const fresh = { ...original, expectedRevision: 3, expectedVersion: 2 };
  expect((await mutateEntry(id, birthday.id, { ...fresh, expectedRevision: 1 })).status).toBe(409);
  expect(await ownEntry(id, birthday.id)).toMatchObject({ value: "03-01", shared: false, version: 2 });
  expect((await mutateEntry(id, birthday.id, fresh)).status).toBe(204);
  await settings(3, "birthday");
  expect((await mutateEntry(id, birthday.id, { ...fresh, expectedRevision: 4, expectedVersion: 4 })).status).toBe(409);
  expect(await (await sharedProfile(id, membershipId)).json()).toMatchObject({ fields: [], layout: emptyLayout });
  await settings(4);
  expect((await mutateEntry(id, birthday.id, { ...fresh, expectedRevision: 3, expectedVersion: 4 })).status).toBe(409);
  expect(await (await sharedProfile(id, membershipId)).json()).toMatchObject({ fields: [], layout: emptyLayout });
  await settings(5, "birthday");
  const clear = { expectedRevision: 6, expectedVersion: 4 };
  expect((await mutateEntry(id, birthday.id, { ...clear, expectedRevision: 5 }, "DELETE")).status).toBe(409);
  expect((await mutateEntry(id, birthday.id, { ...clear, expectedVersion: 3 }, "DELETE")).status).toBe(409);
  expect((await mutateEntry(id, birthday.id, clear, "DELETE")).status).toBe(204);
  expect(await (await memberProfile(id)).json()).toMatchObject({ inactiveEntries: [] });
  await settings(6);
  expect((await mutateEntry(id, birthday.id, { ...original, expectedRevision: 7 })).status).toBe(409);
  expect(await ownEntry(id, birthday.id)).toMatchObject({ value: null, shared: false, version: 5 });
});

it("restricting one date clears its sharing choices without affecting other fields or communities", async () => {
  const first = memberDates("Field privacy");
  const second = memberDates("Separate field privacy");
  await first.settings(0);
  await second.settings(0);
  const share = { expectedRevision: 1, expectedVersion: 0, value: "04-01", shared: true };
  expect((await mutateEntry(first.id, first.birthday.id, share)).status).toBe(204);
  expect((await mutateEntry(first.id, first.milestone.id, { ...share, value: "2020-04-01" })).status).toBe(204);
  expect((await mutateEntry(second.id, second.birthday.id, share)).status).toBe(204);
  expect((await mutateEntry(first.id, first.birthday.id, share, "PUT", owner)).status).toBe(204);
  const organizer = app.db.select({ id: membership.id }).from(membership)
    .where(eq(membership.communityId, first.id)).all().find(({ id }) => id !== first.membershipId);
  if (!organizer) throw new Error("Missing organizer");
  const before = sharedMemberProfileSchema.parse(await (await sharedProfile(first.id, first.membershipId)).json());
  expect(before.fields).toContainEqual({
    id: first.birthday.id, name: "Birthday", type: "date", format: "month-day", value: "04-01", audience: "community-members",
  });

  // Suspension through Members is tested with the whole app, in apps/api.
  const access = (status: "suspended" | "active") => app.db.update(membership).set({ status }).where(eq(membership.id, first.membershipId)).run();
  access("suspended");
  const settings = {
    expectedRevision: 1,
    fields: [
      { ...first.birthday, sharing: "only-me" },
      { ...first.milestone, sharing: "member-chooses" },
    ],
    layout: first.layout,
  };
  expect((await put(settings, first.id)).status).toBe(200);
  expect(await (await sharedProfile(first.id, organizer.id)).json()).toMatchObject({ fields: [], layout: emptyLayout });
  expect(await (await sharedProfile(second.id, second.membershipId)).json()).toMatchObject({ fields: [{ value: "04-01" }] });
  access("active");
  expect(await ownEntry(first.id, first.birthday.id)).toMatchObject({ sharing: "only-me", shared: false, value: "04-01", version: 2 });
  expect(await ownEntry(first.id, first.milestone.id)).toMatchObject({ sharing: "member-chooses", shared: true, version: 1 });
  expect(await (await sharedProfile(first.id, first.membershipId)).json()).toMatchObject({
    fields: [{ id: first.milestone.id, value: "2020-04-01" }],
  });

  const edit = { ...share, expectedRevision: 2, expectedVersion: 2, value: "05-01" };
  const rejectedShare = await mutateEntry(first.id, first.birthday.id, edit);
  expect(rejectedShare.status).toBe(409);
  expect(await rejectedShare.json()).toMatchObject({ code: "PROFILE_DATE_SHARING_UNAVAILABLE" });
  expect((await mutateEntry(first.id, first.birthday.id, { ...edit, shared: false })).status).toBe(204);
  expect((await put({
    ...settings, expectedRevision: 2, fields: settings.fields.map((field) => ({ ...field, sharing: "member-chooses" })),
  }, first.id)).status).toBe(200);
  expect(await (await sharedProfile(first.id, first.membershipId)).json()).toMatchObject({
    fields: [{ id: first.milestone.id }],
  });
  expect(await ownEntry(first.id, first.birthday.id)).toMatchObject({ shared: false, value: "05-01", version: 3 });
  expect((await mutateEntry(first.id, first.birthday.id, { ...edit, expectedVersion: 3 })).status).toBe(409);
  expect((await mutateEntry(first.id, first.birthday.id, { ...edit, expectedRevision: 3, expectedVersion: 3 })).status).toBe(204);
  const after = sharedMemberProfileSchema.parse(await (await sharedProfile(first.id, first.membershipId)).json());
  expect(after.fields).toHaveLength(2);
  expect(after.fields).toContainEqual({
    id: first.birthday.id, name: "Birthday", type: "date", format: "month-day", value: "05-01", audience: "community-members",
  });
  expect(after.fields).toContainEqual({
    id: first.milestone.id, name: "Milestone", type: "date", format: "full-date", value: "2020-04-01", audience: "community-members",
  });
});

it("member entries stay scoped to the active membership and cascade when it is deleted", async () => {
  const first = memberDates("Scoped member dates");
  const second = memberDates("Separate member dates");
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

  await first.settings(1, "birthday");
  const stored = () => app.db.select().from(profileDateEntry).where(eq(profileDateEntry.membershipId, first.membershipId)).all();
  expect(stored()).toMatchObject([{ value: "04-01", shared: false }]);
  app.db.delete(membership).where(eq(membership.id, first.membershipId)).run();
  expect(stored()).toEqual([]);
  expect(await ownEntry(second.id, second.birthday.id)).toMatchObject({ value: "05-01", shared: true });
});

afterAll(async () => app?.close());

const settingsPath = (id = communityId) => "/api/communities/" + id + "/profile-dates/settings";
const emptyLayout = { sections: [] };

function put(json: object, id = communityId, cookie = owner) {
  return app.request(settingsPath(id), { method: "PUT", cookie, json });
}

it("owner settings start empty and atomically preserve field identities when flattening and archiving", async () => {
  const initial = await app.request(settingsPath(), { cookie: owner });
  expect(initial.status).toBe(200);
  expect(await initial.json()).toEqual({ revision: 0, fields: [], layout: emptyLayout });
  expect((await app.request(settingsPath())).status).toBe(401);
  expect((await app.request(settingsPath(), { cookie: member })).status).toBe(404);
  expect((await put({ expectedRevision: 0, fields: [], layout: emptyLayout }, communityId, member)).status).toBe(404);

  const birthday = { id: randomUUID(), name: "Birthday", type: "date", format: "month-day", helpText: "", archived: false, required: false, sharing: memberChooses };
  const soberDate = { id: randomUUID(), name: "Sober Date", type: "date", format: "full-date", helpText: "Optional", archived: false, required: false, sharing: "only-me" };
  const firstMeeting = { ...soberDate, id: randomUUID(), name: "First Meeting" };
  const fields = [birthday, soberDate, firstMeeting];
  const inner = { id: randomUUID(), name: "Milestones", fieldIds: [firstMeeting.id] };
  const section = { id: randomUUID(), name: "About me", fieldIds: [soberDate.id], subsections: [inner] };
  const dates = { id: randomUUID(), name: "Dates", icon: null, fieldIds: [birthday.id], subsections: [] };
  const layout = { sections: [dates, section] };
  const input = { expectedRevision: 0, fields, layout };
  const concurrent = await Promise.all([put(input), put(input)]);
  expect(concurrent.map(({ status }) => status).sort()).toEqual([200, 409]);
  const first = concurrent.find(({ ok }) => ok);
  expect(await first?.json()).toMatchObject({ revision: 1, layout });
  expect((await put(input, otherCommunityId)).status).toBe(400);
  expect((await put({ ...input, fields: [], layout: { sections: [{ ...section, fieldIds: [], subsections: [] }] } }, otherCommunityId)).status).toBe(400);
  // A layout needs a section, and every active date needs one.
  expect((await put({ expectedRevision: 1, fields: [], layout: emptyLayout })).status).toBe(400);
  expect((await put({ expectedRevision: 1, fields, layout: { sections: [{ ...dates, fieldIds: [birthday.id] }, { ...section, fieldIds: [], subsections: [] }] } })).status).toBe(400);

  for (const invalid of [
    { ...input, fields: [birthday, { ...soberDate, sharing: undefined }, firstMeeting] },
    { ...input, fields: [birthday, { ...soberDate, sharing: "public" }, firstMeeting] },
    { ...input, fields: [{ ...birthday, name: " " }, soberDate, firstMeeting] },
    { ...input, fields: [{ ...birthday, helpText: "x".repeat(1_000) }, soberDate, firstMeeting] },
    { ...input, fields: [{ ...birthday, format: "full-date" }, soberDate, firstMeeting] },
    { ...input, layout: { sections: [{ ...dates, fieldIds: [birthday.id, soberDate.id] }, section] } },
    { ...input, layout: { sections: [{ ...dates, fieldIds: [randomUUID()] }, section] } },
    { ...input, layout: { ...layout, sections: [{ ...section, subsections: [{ ...inner, subsections: [inner] }] }] } },
    { ...input, fields: [birthday, soberDate], layout: { sections: [] } },
  ]) {
    expect((await put({ ...invalid, expectedRevision: 1 })).status).toBe(400);
  }

  const renamedBirthday = { ...birthday, name: " Date of birth " };
  const renamed = [renamedBirthday, soberDate, firstMeeting];
  const withoutSubsection = { sections: [dates, { ...section, fieldIds: [soberDate.id, firstMeeting.id], subsections: [] }] };
  const emptied = { ...section, fieldIds: [], subsections: [] };
  const flattened = { sections: [{ ...dates, fieldIds: [birthday.id, soberDate.id, firstMeeting.id] }, emptied] };
  const archived = { sections: [{ ...dates, fieldIds: [birthday.id, firstMeeting.id] }, emptied] };
  for (const [index, [nextFields, nextLayout]] of [
    [renamed, withoutSubsection],
    [renamed, flattened],
    [[renamedBirthday, { ...soberDate, archived: true }, firstMeeting], archived],
    [renamed, flattened],
  ].entries()) {
    const response = await put({ expectedRevision: index + 1, fields: nextFields, layout: nextLayout });
    expect(response.status).toBe(200);
    const saved = profileDateSettingsSchema.parse(await response.json());
    expect(saved).toMatchObject({ revision: index + 2, layout: nextLayout });
    expect(saved.fields).toContainEqual({ ...birthday, name: "Date of birth" });
  }

  const after = await app.request(settingsPath(), { cookie: owner });
  const persisted = profileDateSettingsSchema.parse(await after.json());
  expect(persisted).toMatchObject({ revision: 5, layout: flattened });
  expect(persisted.fields).toHaveLength(3);
  for (const field of [{ ...birthday, name: "Date of birth" }, soberDate, firstMeeting]) {
    expect(persisted.fields).toContainEqual(field);
  }
  expect(await (await app.request(settingsPath(otherCommunityId), { cookie: owner })).json()).toEqual({
    revision: 0, fields: [], layout: emptyLayout,
  });
});

it("section icons are saved per community and shown in settings, own profile, and shared profile", async () => {
  const { id, membershipId, birthday } = memberDates("Section icons");
  const section = { id: randomUUID(), name: "Celebrations", fieldIds: [birthday.id], icon: "cake",
    subsections: [{ id: randomUUID(), name: "Family", fieldIds: [] }] };
  const unset = { id: randomUUID(), name: "Other dates", fieldIds: [], subsections: [] };
  const input = { expectedRevision: 0, fields: [birthday], layout: { sections: [section, unset] } };
  const response = await put(input, id);
  expect(response.status).toBe(200);
  const saved = profileDateSettingsSchema.parse(await response.json());
  expect(saved.layout.sections.map(({ icon }) => icon)).toEqual(["cake", null]);
  expect(saved.layout.sections[0]?.subsections).toEqual(section.subsections);

  const reloaded = profileDateSettingsSchema.parse(await (await app.request(settingsPath(id), { cookie: owner })).json());
  expect(reloaded.layout.sections.map(({ icon }) => icon)).toEqual(["cake", null]);
  const own = selfProfileDatesSchema.parse(await (await memberProfile(id)).json());
  expect(own.layout.sections[0]).toMatchObject({ name: "Celebrations", icon: "cake" });

  expect((await mutateEntry(id, birthday.id, { expectedRevision: 1, expectedVersion: 0, value: "03-14", shared: true })).status).toBe(204);
  const shared = sharedMemberProfileSchema.parse(await (await sharedProfile(id, membershipId)).json());
  expect(shared.layout.sections.map(({ name, icon }) => ({ name, icon }))).toEqual([{ name: "Celebrations", icon: "cake" }]);

  const changed = await put({ ...input, expectedRevision: 1, layout: { sections: [{ ...section, icon: "heart" }, unset] } }, id);
  expect(profileDateSettingsSchema.parse(await changed.json()).layout.sections.map(({ icon }) => icon)).toEqual(["heart", null]);
  const cleared = await put({ ...input, expectedRevision: 2, layout: { sections: [{ ...section, icon: null }, unset] } }, id);
  expect(profileDateSettingsSchema.parse(await cleared.json()).layout.sections.map(({ icon }) => icon)).toEqual([null, null]);

  const other = profileDateSettingsSchema.parse(await (await app.request(settingsPath(otherCommunityId), { cookie: owner })).json());
  expect(other.layout.sections).toEqual([]);
});

it("rejects unknown section icons and leaves saved icons unchanged", async () => {
  const id = createCommunity("Invalid section icons");
  const section = { id: randomUUID(), name: "Celebrations", fieldIds: [], icon: "star", subsections: [] };
  const input = { expectedRevision: 0, fields: [], layout: { sections: [section] } };
  expect((await put(input, id)).status).toBe(200);
  for (const icon of ["skull", "", 7, ["star"]]) {
    const response = await put({ ...input, expectedRevision: 1, layout: { sections: [{ ...section, icon }] } }, id);
    expect(response.status).toBe(400);
  }
  const subsection = { id: randomUUID(), name: "Kids", fieldIds: [], icon: "star" };
  expect((await put({ ...input, expectedRevision: 1, layout: { sections: [{ ...section, subsections: [subsection] }] } }, id)).status).toBe(400);
  const after = profileDateSettingsSchema.parse(await (await app.request(settingsPath(id), { cookie: owner })).json());
  expect(after).toMatchObject({ revision: 1, layout: { sections: [{ icon: "star" }] } });
  // Older clients that omit the icon leave a section without one.
  const withoutIcon = { id: section.id, name: section.name, fieldIds: section.fieldIds, subsections: section.subsections };
  const legacy = await put({ ...input, expectedRevision: 1, layout: { sections: [withoutIcon] } }, id);
  expect(profileDateSettingsSchema.parse(await legacy.json()).layout.sections[0]?.icon).toBeNull();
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
    const upgraded = openDatabase(path, platformSchema);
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

it("legacy field sharing preserves identifiers and archives dates from disabled communities", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-field-sharing-"));
  const path = join(directory, "before-field-sharing.sqlite");
  const legacy = [true, false].map((enabled) => ({
    enabled, communityId: randomUUID(), membershipId: randomUUID(), sectionId: randomUUID(), fieldId: randomUUID(),
  }));
  const accountId = randomUUID();
  try {
    const sqlite = new Sqlite(path);
    try {
      sqlite.pragma("foreign_keys = ON");
      sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
      const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
      const prior = readMigrationFiles({ migrationsFolder: "apps/api/migrations" }).slice(0, 11);
      for (const migration of prior) {
        for (const statement of migration.sql) sqlite.exec(statement);
        record.run(migration.hash, migration.folderMillis);
      }
      sqlite.prepare("INSERT INTO user (id, name, email, created_at, updated_at) VALUES (?, 'Member', 'older@example.test', 0, 0)")
        .run(accountId);
      for (const { enabled, communityId, membershipId, sectionId, fieldId } of legacy) {
        sqlite.prepare(`INSERT INTO community (id, slug, name, purpose, guidelines, theme, created_at)
          VALUES (?, ?, 'Older community', 'Spend time together', 'Be kind', 'grove', 0)`).run(communityId, communityId);
        sqlite.prepare("INSERT INTO profile_date_settings (community_id, enabled, revision) VALUES (?, ?, 4)")
          .run(communityId, Number(enabled));
        sqlite.prepare(`INSERT INTO membership (id, community_id, account_id, display_name, role, created_at)
          VALUES (?, ?, ?, 'Member', 'member', 0)`).run(membershipId, communityId, accountId);
        sqlite.prepare("INSERT INTO profile_date_section (id, community_id, name, position) VALUES (?, ?, 'Dates', 0)")
          .run(sectionId, communityId);
        sqlite.prepare(`INSERT INTO profile_date_field (id, community_id, section_id, name, help_text, format, archived, position)
          VALUES (?, ?, ?, 'Birthday', '', 'month-day', 0, 0)`).run(fieldId, communityId, sectionId);
        sqlite.prepare(`INSERT INTO profile_date_entry (community_id, membership_id, field_id, value, shared, version)
          VALUES (?, ?, ?, '06-01', 1, 3)`).run(communityId, membershipId, fieldId);
      }
    } finally {
      sqlite.close();
    }

    const upgraded = openDatabase(path, platformSchema);
    try {
      for (const { enabled, communityId, membershipId, sectionId, fieldId } of legacy) {
        expect(upgraded.db.select().from(membership).where(eq(membership.id, membershipId)).get()).toMatchObject({ showMemberSince: true });
        expect(upgraded.db.select().from(profileDateSettings).where(eq(profileDateSettings.communityId, communityId)).get())
          .toEqual({ communityId, revision: enabled ? 4 : 5 });
        expect(upgraded.db.select().from(profileDateSection).where(eq(profileDateSection.id, sectionId)).get())
          .toMatchObject({ id: sectionId, communityId, name: "Dates" });
        expect(upgraded.db.select().from(profileDateField).where(eq(profileDateField.id, fieldId)).get())
          .toMatchObject({ id: fieldId, communityId, sectionId, sharing: "member-chooses", archived: !enabled });
        expect(upgraded.db.select().from(profileDateEntry).where(eq(profileDateEntry.membershipId, membershipId)).get())
          .toEqual({ communityId, membershipId, fieldId, value: "06-01", shared: enabled, version: enabled ? 3 : 4 });
      }
    } finally {
      upgraded.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("the default section migration moves ungrouped active dates into a first Dates section", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-default-section-"));
  const path = join(directory, "before-default-section.sqlite");
  const [ungrouped, grouped] = [randomUUID(), randomUUID()];
  const existingSection = randomUUID();
  const [late, early, archived, kept] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  try {
    const sqlite = new Sqlite(path);
    try {
      sqlite.pragma("foreign_keys = ON");
      sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
      const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
      const prior = readMigrationFiles({ migrationsFolder: "apps/api/migrations" }).slice(0, 21);
      expect(prior).toHaveLength(21);
      for (const migration of prior) {
        for (const statement of migration.sql) sqlite.exec(statement);
        record.run(migration.hash, migration.folderMillis);
      }
      for (const communityId of [ungrouped, grouped]) {
        sqlite.prepare(`INSERT INTO community (id, slug, name, purpose, guidelines, theme, created_at)
          VALUES (?, ?, 'Older community', 'Spend time together', 'Be kind', 'grove', 0)`).run(communityId, communityId);
        sqlite.prepare("INSERT INTO profile_date_settings (community_id, revision) VALUES (?, 3)").run(communityId);
      }
      sqlite.prepare("INSERT INTO profile_date_section (id, community_id, name, position) VALUES (?, ?, 'About me', 0)")
        .run(existingSection, ungrouped);
      const insertField = sqlite.prepare(`INSERT INTO profile_date_field (id, community_id, section_id, name, help_text, format, archived, position)
        VALUES (?, ?, ?, ?, '', 'month-day', ?, ?)`);
      insertField.run(late, ungrouped, null, "Late", 0, 1);
      insertField.run(early, ungrouped, null, "Early", 0, 0);
      insertField.run(archived, ungrouped, null, "Archived", 1, 2);
      insertField.run(kept, grouped, null, "Kept", 1, 0);
    } finally {
      sqlite.close();
    }
    const upgraded = openDatabase(path, platformSchema);
    try {
      const sections = upgraded.db.select().from(profileDateSection).where(eq(profileDateSection.communityId, ungrouped)).all()
        .sort((a, b) => a.position - b.position);
      expect(sections).toMatchObject([
        { name: "Dates", icon: null, parentId: null, position: 0 }, { id: existingSection, name: "About me", position: 1 },
      ]);
      const datesId = sections[0]?.id ?? "";
      expect(datesId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      const field = (id: string) => upgraded.db.select().from(profileDateField).where(eq(profileDateField.id, id)).get();
      expect(field(late)).toMatchObject({ sectionId: datesId, position: 1 });
      expect(field(early)).toMatchObject({ sectionId: datesId, position: 0 });
      expect(field(archived)?.sectionId).toBeNull();
      expect(field(kept)?.sectionId).toBeNull();
      expect(upgraded.db.select().from(profileDateSection).where(eq(profileDateSection.communityId, grouped)).all()).toEqual([]);
      const revision = (id: string) => upgraded.db.select().from(profileDateSettings).where(eq(profileDateSettings.communityId, id)).get()?.revision;
      expect([revision(ungrouped), revision(grouped)]).toEqual([4, 3]);
    } finally {
      upgraded.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
