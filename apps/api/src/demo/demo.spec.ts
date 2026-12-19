import { randomUUID } from "node:crypto";
import { mkdir, readdir, rmdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { z } from "zod";
import * as schema from "../db/schema.js";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { and, eq, is, sql } from "drizzle-orm";
import { SQLiteTable } from "drizzle-orm/sqlite-core";
import { communitiesSchema, communitySchema, communityThemeSchema } from "../../../../libs/contracts/src/community.js";
import { suggestedTimesSchema, usualTimeSlotsSchema } from "#usual-times/contracts";
import { memberDirectorySchema } from "#members/contracts";
import { profileDateSettingsSchema, sharedMemberProfileSchema } from "#profile-dates/contracts";
import { openTestApp } from "../testing/test-app.js";
import { demoResetTables } from "./demo.js";
import { community, user } from "#platform/api/schema";
import * as platformSchema from "#platform/api/schema";
import type { TestApp } from "../testing/test-app.js";

// Seeding stores 20 face photos in every community, so a seed or reset takes longer on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

let app: TestApp;
beforeAll(async () => { app = await openTestApp({ demo: true }); });
afterAll(async () => app?.close());
async function enter(persona: string) {
  const response = await app.request("/api/dev/demo/enter/" + persona, { method: "POST" });
  expect(response.status).toBe(200);
  const value = response.headers.getSetCookie().find((cookie) => cookie.startsWith("folkstead-demo-test.session_token="));
  if (!value) throw new Error("Expected demo session cookie");
  return value.split(";", 1).join("");
}

const seededPicks = [
  { name: "Dylan H", options: ["Can set up"], shared: false },
  { name: "Lisa M", options: ["Can drive"], shared: true },
  { name: "Val M", options: ["Can host", "Can set up"], shared: true },
];

/** Every seeded entry of the named Choice field with its membership's display name and chosen option labels. */
function volunteerPicks(testApp: TestApp, fieldName = "Volunteer interests") {
  const entries = testApp.db.select({ name: platformSchema.membership.displayName, shared: schema.profileDateEntry.shared, value: schema.profileDateEntry.value, version: schema.profileDateEntry.version,
    membershipId: schema.profileDateEntry.membershipId, fieldId: schema.profileDateEntry.fieldId })
    .from(schema.profileDateEntry).innerJoin(platformSchema.membership, eq(platformSchema.membership.id, schema.profileDateEntry.membershipId))
    .innerJoin(schema.profileDateField, and(eq(schema.profileDateField.communityId, schema.profileDateEntry.communityId),
      eq(schema.profileDateField.id, schema.profileDateEntry.fieldId)))
    .where(and(eq(schema.profileDateField.type, "choice"), eq(schema.profileDateField.name, fieldName))).all();
  expect(entries.every(({ value, version }) => value === null && version === 1)).toBe(true);
  return entries.map(({ name, shared, membershipId, fieldId }) => ({
    name, shared,
    options: testApp.db.select({ label: schema.profileFieldOption.label }).from(schema.profileFieldChoice)
      .innerJoin(schema.profileFieldOption, eq(schema.profileFieldOption.id, schema.profileFieldChoice.optionId))
      .where(sql`${schema.profileFieldChoice.membershipId} = ${membershipId} and ${schema.profileFieldChoice.fieldId} = ${fieldId}`).all()
      .map(({ label }) => label).sort(),
  })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Seeded usual times: about two thirds of the 25 people share a grid, one has dismissed the reminder, the rest have no row. */
function expectSeededUsualTimes(testApp: TestApp) {
  const rows = testApp.db.select().from(schema.accountUsualTimes).all();
  expect(rows).toHaveLength(18);
  const grids = rows.map((row) => usualTimeSlotsSchema.parse(JSON.parse(row.slots)));
  expect(grids.filter((slots) => slots.length === 0)).toHaveLength(1);
  expect(grids.filter((slots) => slots.length > 0)).toHaveLength(17);
  expect(rows.every((row) => row.timeZone === "America/New_York")).toBe(true);
  expect(grids.filter((slots) => slots.length === 21)).toHaveLength(1);
}

/** Four Samba 1 members show Available to call; one is free at every time, so the badge always appears for her. */
async function expectSeededAvailableToCall(testApp: TestApp, cookie: string) {
  const preferences = testApp.db.select({ preferenceCreatedAt: schema.availableToCall.createdAt, membershipCreatedAt: platformSchema.membership.createdAt })
    .from(schema.availableToCall).innerJoin(platformSchema.membership, and(
      eq(platformSchema.membership.id, schema.availableToCall.membershipId),
      eq(platformSchema.membership.communityId, schema.availableToCall.communityId),
    )).all();
  expect(preferences).toHaveLength(4);
  expect(preferences.every(({ preferenceCreatedAt, membershipCreatedAt }) => preferenceCreatedAt >= membershipCreatedAt)).toBe(true);
  const rows = communitiesSchema.parse(await (await testApp.request("/api/me/communities", { cookie })).json());
  const samba = rows.find((row) => row.name === "Samba 1");
  if (!samba) throw new Error("Expected Samba 1");
  const directory = memberDirectorySchema.parse(await (await testApp.request("/api/communities/" + samba.id + "/members", { cookie })).json());
  const badged = (name: string) => directory.members.find(({ displayName }) => displayName === name)?.badges.some(({ feature }) => feature === "available-to-call");
  expect(badged("Yuki S")).toBe(true);
  expect(badged("Jan G")).toBe(false);
}

async function dateSettings(testApp: TestApp, communityId: string, cookie: string) {
  const response = await testApp.request(`/api/communities/${communityId}/profile-dates/settings`, { cookie });
  expect(response.status).toBe(200);
  return profileDateSettingsSchema.parse(await response.json());
}

it("gives each seeded community its own distinct theme from the palette pool", async () => {
  expect((await app.request("/api/dev/demo/seed", { method: "POST" })).status).toBe(200);
  const themes = app.db.select({ theme: community.theme }).from(community).all().map((row) => row.theme);
  expect(new Set(themes).size).toBe(themes.length);
  for (const theme of themes) expect(communityThemeSchema.options).toContain(theme);
});

it("seeds verified examples once, preserves edits, and enters normal isolated memberships", async () => {
  expect((await app.request("/api/dev/demo")).status).toBe(200);
  expect((await app.request("/api/dev/demo/seed", { method: "POST" })).status).toBe(200);
  expect(app.db.select().from(user).all()).toHaveLength(25);
  expect(app.db.select().from(user).all().every((row) => row.emailVerified && row.email.endsWith(".test"))).toBe(true);
  expect(app.db.select().from(schema.account).all()).toHaveLength(8);
  expectSeededUsualTimes(app);
  const mary = await enter("mary-b");
  const rows = communitiesSchema.parse(await (await app.request("/api/me/communities", { cookie: mary })).json());
  expect(rows).toHaveLength(9);
  for (const row of rows) {
    const sections = app.db.select().from(schema.profileDateSection).where(eq(schema.profileDateSection.communityId, row.id)).all();
    const about = sections.find((section) => section.name === "About");
    expect(about?.position).toBe(0);
    const fields = app.db.select().from(schema.profileDateField).where(eq(schema.profileDateField.communityId, row.id)).all();
    for (const name of ["About Me", "Interests", "Town or Region", "Website"]) {
      const field = fields.find((item) => item.name === name);
      expect(field?.sectionId).toBe(about?.id);
      expect(field?.sharing).toBe("community-visible");
    }
    expect(fields.some((field) => field.name === "Joined")).toBe(false);
    const members = app.db.select().from(platformSchema.membership).where(eq(platformSchema.membership.communityId, row.id)).all();
    const aboutEntries = app.db.select().from(schema.profileDateEntry).where(eq(schema.profileDateEntry.communityId, row.id)).all()
      .filter((entry) => fields.some((field) => field.id === entry.fieldId && field.sectionId === about?.id));
    expect(aboutEntries.some((entry) => entry.shared)).toBe(true);
    expect(aboutEntries.some((entry) => !entry.shared)).toBe(true);
    expect(aboutEntries.length).toBeLessThan(members.length * 4);
    const communityRow = app.db.select().from(community).where(eq(community.id, row.id)).get();
    if (!communityRow) throw new Error("Missing demo community");
    expect(members.every((member) => member.createdAt >= communityRow.createdAt)).toBe(true);
    expect(new Set(members.map((member) => member.createdAt.toISOString().slice(0, 7))).size).toBeGreaterThan(1);
  }
  expect(rows.filter((row) => row.membership.role === "owner").map((row) => row.name).sort()).toEqual(["Rummikub", "Samba 2"]);
  await expectSeededAvailableToCall(app, mary);
  const dylanRows = communitiesSchema.parse(await (await app.request("/api/me/communities", { cookie: await enter("dylan-h") })).json());
  expect(dylanRows).toHaveLength(9);
  expect(dylanRows.every((row) => row.membership.role === "member" && row.membership.displayName === "Dylan H")).toBe(true);
  const first = rows.find((row) => row.name === "Rummikub");
  const second = rows.find((row) => row.name === "Samba 1");
  if (!first || !second) throw new Error("Expected both communities");
  const directory = memberDirectorySchema.parse(await (await app.request("/api/communities/" + first.id + "/members", { cookie: mary })).json());
  expect(directory.members).toHaveLength(12);
  const suggested = suggestedTimesSchema.parse(await (await app.request("/api/communities/" + first.id + "/suggested-times", { cookie: mary })).json());
  expect(suggested.membersTotal).toBe(12);
  expect(suggested).toEqual({
    membersTotal: 12, membersShared: 9,
    suggestions: [
      { day: "sat", part: "afternoon", suits: 7 }, { day: "sun", part: "morning", suits: 6 }, { day: "thu", part: "evening", suits: 4 },
      { day: "fri", part: "evening", suits: 3 }, { day: "mon", part: "morning", suits: 2 },
    ],
  });
  const folded = directory.members.map(({ displayName }) => displayName.trim().toLowerCase());
  expect(new Set(folded).size).toBe(folded.length);
  expect(directory.members.filter(({ owner }) => owner).map(({ displayName }) => displayName)).toEqual(["Mary B"]);
  const tableDates = await dateSettings(app, first.id, mary);
  expect(tableDates.layout.sections.map(({ name }) => name)).toEqual(["About", "Dates"]);
  expect(tableDates.fields.map(({ name }) => name)).toEqual(expect.arrayContaining(["About Me", "Interests", "Town or Region", "Website", "Birthday", "First Game"]));
  const birthday = tableDates.fields.find(({ name }) => name === "Birthday");
  if (!birthday) throw new Error("Expected Birthday field");
  const editedDates = await app.request(`/api/communities/${first.id}/profile-dates/settings`, { method: "PUT", cookie: mary, json: {
    expectedRevision: tableDates.revision,
    fields: tableDates.fields.map((field) => field.id === birthday.id ? { ...field, archived: true } : field),
    layout: { sections: tableDates.layout.sections.map((section) => ({ ...section, fieldIds: section.fieldIds.filter((id) => id !== birthday.id) })) },
  } });
  expect(editedDates.status).toBe(200);
  app.db.update(community).set({ name: "My edited example" }).where(eq(community.id, first.id)).run();
  expect((await app.request("/api/dev/demo/seed", { method: "POST" })).status).toBe(200);
  expect(app.db.select().from(community).where(eq(community.id, first.id)).get()?.name).toBe("My edited example");
  expect(await dateSettings(app, first.id, mary)).toEqual(profileDateSettingsSchema.parse(await editedDates.json()));
  // Lisa M is not in Mahjong 2, so it does not exist for her.
  expect((await app.request("/api/communities/mahjong-2", { cookie: await enter("lisa-m") })).status).toBe(404);
  const kyle = await enter("kyle-g");
  const sambaDates = await dateSettings(app, second.id, kyle);
  const firstParade = sambaDates.fields.find((field) => field.name === "First Parade" && field.type === "date" && field.format === "full-date");
  if (!firstParade) throw new Error("Expected First Parade");
  expect(sambaDates.layout.sections).toMatchObject([{ name: "About" }, { name: "Dates" }, {
    name: "Samba journey", icon: "star", fieldIds: [], subsections: [{ name: "Milestones", fieldIds: [firstParade.id] }],
  }]);
  expect(sambaDates.layout.sections[1]?.fieldIds).toHaveLength(1);
  expect(app.db.select().from(schema.profileDateEntry).all().length).toBeGreaterThan(0);
  const social = rows.find((row) => row.name === "Social Group 1");
  if (!social) throw new Error("Expected Social Group 1");
  const socialDates = await dateSettings(app, social.id, await enter("debbie-n"));
  const namesIn = (ids: string[]) => ids.map((id) => socialDates.fields.find((field) => field.id === id)?.name);
  expect(socialDates.fields.map((field) => {
    switch (field.type) {
      case "date": return { name: field.name, type: field.type, format: field.format };
      case "choice": return { name: field.name, type: field.type, selection: field.selection, options: field.options.map(({ label }) => label) };
      case "text": return { name: field.name, type: field.type, format: field.format };
      case "link":
      case "phone":
      case "email": return { name: field.name, type: field.type };
      default: return field satisfies never;
    }
  })).toEqual(expect.arrayContaining([
    { name: "Birthday", type: "date", format: "month-day" },
    { name: "Volunteer interests", type: "choice", selection: "multiple", options: ["Can host", "Can drive", "Can set up", "Can bring food"] },
    { name: "Town or Region", type: "text", format: "short" },
    { name: "About Me", type: "text", format: "multiline" },
    { name: "Website", type: "link" },
    { name: "Preferred contact", type: "choice", selection: "single", options: ["Chat", "Phone", "Email"] },
  ]));
  expect(socialDates.fields).toHaveLength(7);
  const [aboutSection, datesSection] = socialDates.layout.sections;
  expect(socialDates.layout.sections).toHaveLength(2);
  expect([datesSection?.name, namesIn(datesSection?.fieldIds ?? [])]).toEqual(["Dates", ["Birthday"]]);
  expect([aboutSection?.name, namesIn(aboutSection?.fieldIds ?? [])]).toEqual(["About", ["About Me", "Interests", "Town or Region", "Website", "Volunteer interests", "Preferred contact"]]);
  expect(volunteerPicks(app)).toEqual(seededPicks);
  expect(volunteerPicks(app, "Preferred contact")).toEqual([
    { name: "Dylan H", shared: false, options: ["Phone"] },
    { name: "Lisa M", shared: true, options: ["Email"] },
    { name: "Val M", shared: true, options: ["Chat"] },
  ]);
  // A neighbor sees what Val M confirmed, and nothing Dylan H left as a draft.
  const members = app.db.select({ id: platformSchema.membership.id, name: platformSchema.membership.displayName }).from(platformSchema.membership)
    .where(eq(platformSchema.membership.communityId, social.id)).all();
  const profileOf = async (name: string) => {
    const memberId = members.find((member) => member.name === name)?.id;
    if (!memberId) throw new Error("Missing " + name);
    const response = await app.request("/api/communities/" + social.id + "/members/" + memberId + "/profile", { cookie: await enter("debbie-n") });
    expect(response.status).toBe(200);
    return sharedMemberProfileSchema.parse(await response.json());
  };
  const val = await profileOf("Val M");
  expect(val.fields.map((field) => field.name)).toEqual(
    expect.arrayContaining(["Volunteer interests", "Town or Region", "About Me", "Website", "Preferred contact"]));
  const about = val.fields.find((field) => field.type === "text" && field.format === "multiline");
  expect(about?.type === "text" && about.value.includes("\n")).toBe(true);
  expect(val.fields.find((field) => field.type === "link")).toMatchObject({ value: "https://example.com/val" });
  expect((await profileOf("Dylan H")).fields.filter((field) => field.type !== "date")).toEqual([]);
  const kyleRows = communitiesSchema.parse(await (await app.request("/api/me/communities", { cookie: kyle })).json());
  expect(kyleRows.filter((row) => row.membership.role === "owner").map((row) => row.name).sort()).toEqual(["Mahjong 1", "Samba 1"]);
  expect((await app.request("/api/dev/demo/enter/other", { method: "POST" })).status).toBe(404);
  expect((await app.request("/api/dev/demo/reset", { method: "POST", headers: { origin: "http://evil.test" } })).status).toBe(403);
  app.db.run(sql`CREATE TRIGGER fail_demo BEFORE INSERT ON membership BEGIN SELECT RAISE(ABORT, 'rollback'); END`);
  expect((await app.request("/api/dev/demo/reset", { method: "POST" })).status).toBe(500);
  expect((await app.request("/api/session", { cookie: mary })).status).toBe(200);
  app.db.run(sql`DROP TRIGGER fail_demo`);
  await app.register("extra@example.test");
  const extra = await app.signIn("extra@example.test");
  app.inbox.messages.push({ to: "old@example.test", subject: "Old invitation", text: "old" });
  expect((await app.request("/api/dev/demo/reset", { method: "POST" })).status).toBe(200);
  expect((await app.request("/api/session", { cookie: mary })).status).toBe(401);
  expect((await app.request("/api/session", { cookie: extra })).status).toBe(401);
  expect(app.inbox.messages).toEqual([]);
  expect(app.db.select().from(user).all()).toHaveLength(25);
  expectSeededUsualTimes(app);
  expect(app.db.select().from(community).all().some((row) => row.id === first.id)).toBe(false);
  expect((await app.request("/api/session", { cookie: await enter("mary-b") })).status).toBe(200);
});

it("has no demo endpoints in ordinary development or production", async () => {
  for (const local of [true, false]) {
    const ordinary = await openTestApp({ local });
    try {
      for (const path of ["", "/seed", "/reset", "/enter/mary-b"]) {
        expect((await ordinary.request("/api/dev/demo" + path, { method: path ? "POST" : "GET" })).status).toBe(404);
      }
    } finally { await ordinary.close(); }
  }
});


it("resets created domain data, removes old logos, and rejects old invitation tokens", async () => {
  await app.request("/api/dev/demo/reset", { method: "POST" });
  const cookie = await enter("mary-b");
  const communities = communitiesSchema.parse(await (await app.request("/api/me/communities", { cookie })).json());
  const owned = communities.find((row) => row.membership.role === "owner");
  if (!owned) throw new Error("Expected owner community");
  const base = "/api/communities/" + owned.id;
  const settings = await dateSettings(app, owned.id, cookie);
  const birthday = settings.fields.find(({ name }) => name === "Birthday");
  if (!birthday) throw new Error("Expected Birthday field");
  expect((await app.request(base + "/profile-dates/me/" + birthday.id, { method: "PUT", cookie, json: {
    expectedRevision: settings.revision, expectedVersion: 1, value: "10-13", shared: true,
  } })).status).toBe(204);
  const logo = await sharp({ create: { width: 8, height: 8, channels: 3, background: "green" } }).png().toBuffer();
  expect((await app.request(base + "/logo", { method: "PUT", cookie, body: new Uint8Array(logo), headers: { "content-type": "image/png" } })).status).toBe(204);
  const idSchema = z.object({ id: z.uuid() });
  const topic = idSchema.parse(await (await app.request(base + "/threads", {
    cookie, json: { title: "A demo topic", body: "Only the sandbox." }, headers: { "idempotency-key": randomUUID() },
  })).json());
  const answer = await app.request(base + "/threads/" + topic.id + "/replies", {
    cookie, json: { body: "A reply" }, headers: { "idempotency-key": randomUUID() },
  });
  expect(answer.status).toBe(201);
  expect((await app.request(base + "/threads/" + topic.id + "/outcome", {
    method: "PUT", cookie, json: { replyId: idSchema.parse(await answer.json()).id },
  })).status).toBe(200);
  expect(app.db.select().from(schema.threadOutcome).where(eq(schema.threadOutcome.threadId, topic.id)).all()).toHaveLength(1);
  expect((await app.request(base + "/chat/community/messages", {
    cookie, json: { threadId: topic.id }, headers: { "idempotency-key": randomUUID() },
  })).status).toBe(201);
  expect(app.db.select().from(schema.chatMessageThread).where(eq(schema.chatMessageThread.threadId, topic.id)).all()).toHaveLength(1);
  expect((await app.request(base + "/invitations", { cookie, json: { email: "invited@example.test" } })).status).toBe(201);
  const invitationMail = app.inbox.messages.find((message) => message.to === "invited@example.test");
  const token = invitationMail?.text.match(/\/invitations\/([\w-]+)/)?.[1];
  if (!token) throw new Error("Expected invitation mail token");
  const meetupResponse = await app.request(base + "/meetups", {
    cookie, headers: { "idempotency-key": randomUUID() }, json: {
      title: "A demo meetup", description: "Sandbox gathering", localStart: "2099-06-01T12:00",
      planningZone: "UTC", utcOffsetMinutes: 0, durationMinutes: 60, mode: "in-person", location: "The park", meetingUrl: "",
    },
  });
  expect(meetupResponse.status).toBe(201);
  const meetup = idSchema.parse(await meetupResponse.json());
  expect((await app.request(base + "/meetups/" + meetup.id + "/rsvp", {
    cookie: await enter("dylan-h"), method: "PUT", headers: { "idempotency-key": randomUUID() }, json: {
      answer: "yes", participationMode: "in-person", declineReason: null, proposalRevision: 1, expectedRsvpVersion: 0,
    },
  })).status).toBe(200);
  expect((await app.request(base + "/meetups/" + meetup.id + "/cancel", {
    cookie, headers: { "idempotency-key": randomUUID() }, json: { expectedVersion: 1 },
  })).status).toBe(200);
  expect(app.db.select().from(schema.meetupChangeNotice).where(eq(schema.meetupChangeNotice.meetupId, meetup.id)).all()).toHaveLength(1);
  const orphan = randomUUID() + ".webp";
  await writeFile(join(app.directory, "logos", orphan), "orphaned upload");
  await writeFile(join(app.directory, "logos", "keep.txt"), "unrelated local file");
  expect(await readdir(join(app.directory, "logos"))).toHaveLength(3);
  expect((await app.request("/api/dev/demo/reset", { method: "POST" })).status).toBe(200);
  expect(await readdir(join(app.directory, "logos"))).toEqual(["keep.txt"]);
  // Nothing the sandbox user created survives. The fresh examples hold their own rows, but never the old ones.
  for (const [table, column, id] of [
    [schema.chatMessageThread, schema.chatMessageThread.threadId, topic.id], [schema.threadOutcome, schema.threadOutcome.threadId, topic.id], [schema.reply, schema.reply.threadId, topic.id],
    [schema.thread, schema.thread.id, topic.id], [schema.meetupChangeNotice, schema.meetupChangeNotice.meetupId, meetup.id],
    [schema.meetupRsvp, schema.meetupRsvp.meetupId, meetup.id], [schema.meetupMutation, schema.meetupMutation.meetupId, meetup.id],
    [schema.meetup, schema.meetup.id, meetup.id], [schema.profileDateEntry, schema.profileDateEntry.fieldId, birthday.id],
  ] as const) {
    expect(app.db.select().from(table).where(eq(column, id)).all()).toEqual([]);
  }
  for (const table of [schema.invitation, platformSchema.communityLogo, platformSchema.communityActivity, schema.chatMutation, schema.meetupMutation]) {
    expect(app.db.select().from(table).all()).toEqual([]);
  }
  const next = await enter("mary-b");
  expect(volunteerPicks(app)).toEqual(seededPicks);
  const fresh = communitiesSchema.parse(await (await app.request("/api/me/communities", { cookie: next })).json())
    .find((row) => row.membership.role === "owner");
  if (!fresh) throw new Error("Expected fresh owner community");
  const freshDates = await dateSettings(app, fresh.id, next);
  expect(freshDates.fields.filter(({ type }) => type === "date").map(({ name }) => name)).toEqual(["Birthday", "First Game"]);
  expect(freshDates.fields.some(({ id }) => id === birthday.id)).toBe(false);
  expect((await app.request("/api/invitations/" + token, { cookie: next })).status).toBe(404);
  expect((await app.request(base + "/threads/" + topic.id, { cookie: next })).status).toBe(404);
});


it("surfaces incomplete upload cleanup and retries orphan sweeping without database rows", async () => {
  const broken = join(app.directory, "logos", randomUUID() + ".webp");
  await mkdir(broken);
  expect((await app.request("/api/dev/demo/reset", { method: "POST" })).status).toBe(500);
  await rmdir(broken);
  const orphan = join(app.directory, "logos", randomUUID() + ".webp");
  await writeFile(orphan, "unreferenced");
  expect((await app.request("/api/dev/demo/reset", { method: "POST" })).status).toBe(200);
  expect(await readdir(join(app.directory, "logos"))).toEqual(["keep.txt"]);
});

it("seeds beside existing sandbox accounts and communities without replacing edits", async () => {
  const existing = await openTestApp({ demo: true });
  try {
    await existing.register("mary-b@demo.example.test");
    const cookie = await existing.signIn("mary-b@demo.example.test");
    const draft = { name: "Rummikub", purpose: "My own community", guidelines: "My own rules", displayName: "Original owner", theme: "ink" };
    expect((await existing.request("/api/communities", { cookie, json: draft, headers: { "idempotency-key": randomUUID() } })).status).toBe(201);
    expect((await existing.request("/api/dev/demo/seed", { method: "POST" })).status).toBe(200);
    expect(existing.db.select().from(user).all()).toHaveLength(26);
    expect(existing.db.select().from(community).all()).toHaveLength(10);
    expect(existing.db.select().from(community).where(eq(community.slug, "rummikub")).get()?.purpose).toBe("My own community");
    const entered = await existing.request("/api/dev/demo/enter/mary-b", { method: "POST" });
    expect(entered.status).toBe(200);
    const session = entered.headers.getSetCookie().find((value) => value.startsWith("folkstead-demo-test.session_token="));
    if (!session) throw new Error("Expected fixture session");
    const demoCookie = session.split(";", 1).join("");
    const rows = communitiesSchema.parse(await (await existing.request("/api/me/communities", { cookie: demoCookie })).json());
    expect(rows).toHaveLength(9);
    expect(rows.some((row) => row.purpose === "My own community")).toBe(false);
    const fixture = rows.find((row) => row.name === "Rummikub");
    if (!fixture) throw new Error("Expected demo fixture community");
    expect(fixture.slug).toBe("rummikub-" + fixture.id);
    const lookalike = communitySchema.parse(await (await existing.request("/api/communities", {
      cookie: demoCookie, json: draft, headers: { "idempotency-key": randomUUID() },
    })).json());
    expect(lookalike.slug).toBe("rummikub-" + lookalike.id);
    const dylan = existing.db.select().from(schema.verification).where(eq(schema.verification.identifier, "demo:dylan-h")).get();
    if (!dylan) throw new Error("Expected Dylan fixture identity");
    existing.db.insert(platformSchema.membership).values({ id: randomUUID(), communityId: lookalike.id, accountId: dylan.value,
      displayName: "Dylan H", role: "member", createdAt: new Date() }).run();
    const unrelated = existing.db.select().from(community).where(eq(community.slug, "rummikub")).get();
    if (!unrelated) throw new Error("Expected user's original community");
    const unrelatedBefore = await dateSettings(existing, unrelated.id, cookie);
    const lookalikeBefore = await dateSettings(existing, lookalike.id, demoCookie);
    // The fixture's celebration choice and consent point at the fields this removes, as the member's own date does.
    existing.db.delete(schema.profileCelebrationConsent).where(eq(schema.profileCelebrationConsent.communityId, fixture.id)).run();
    existing.db.delete(schema.profileCelebrationSettings).where(eq(schema.profileCelebrationSettings.communityId, fixture.id)).run();
    existing.db.delete(schema.profileDateSettings).where(eq(schema.profileDateSettings.communityId, fixture.id)).run();
    expect((await existing.request("/api/dev/demo/seed", { method: "POST" })).status).toBe(200);
    expect(existing.db.select().from(user).all()).toHaveLength(26);
    expect((await dateSettings(existing, fixture.id, demoCookie)).fields.filter(({ type }) => type === "date").map(({ name }) => name))
      .toEqual(["Birthday", "First Game"]);
    expect(unrelatedBefore.fields.map(({ name }) => name)).not.toContain("First Game");
    expect(await dateSettings(existing, unrelated.id, cookie)).toEqual(unrelatedBefore);
    expect(await dateSettings(existing, lookalike.id, demoCookie)).toEqual(lookalikeBefore);
  } finally { await existing.close(); }
});

it("clears every table on reset, so new tables cannot break it with a foreign key", () => {
  const tables = Object.values({ ...platformSchema, ...schema }).filter((value) => is(value, SQLiteTable));
  expect(tables.length).toBeGreaterThan(0);
  expect(tables.filter((table) => !demoResetTables.includes(table))).toEqual([]);
});

it("lets reset and ordinary requests run while a Chat event stream is open", async () => {
  await app.register("stream-reset@example.test");
  const cookie = await app.signIn("stream-reset@example.test");
  const created = await app.request("/api/communities", {
    cookie, headers: { "idempotency-key": randomUUID() },
    json: { name: "Stream reset", purpose: "Stream", guidelines: "Kind", theme: "ink", displayName: "Streamer" },
  });
  expect(created.status).toBe(201);
  const id = z.object({ id: z.string() }).parse(await created.json()).id;
  const stream = await app.request("/api/communities/" + id + "/chat-arrivals", { cookie, signal: AbortSignal.timeout(10_000) });
  try {
    expect(stream.status).toBe(200);
    expect((await app.request("/api/health", { signal: AbortSignal.timeout(5_000) })).status).toBe(200);
    expect((await app.request("/api/dev/demo/reset", { method: "POST", json: {}, signal: AbortSignal.timeout(5_000) })).status).toBe(200);
  } finally {
    await stream.body?.cancel();
  }
});

it("returns mail sent by the request just before, without a queue between requests", async () => {
  const email = "mail-order@example.test";
  await app.register(email, false);
  expect((await app.request("/api/auth/send-verification-email", { json: { email, callbackURL: "/sign-in" } })).status).toBe(200);
  const inbox = await app.request("/api/dev/inbox");
  expect(inbox.status).toBe(200);
  const body = z.object({ messages: z.array(z.object({ to: z.string() })) }).parse(await inbox.json());
  expect(body.messages.some((message) => message.to === email)).toBe(true);
});
