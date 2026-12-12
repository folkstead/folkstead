import { randomUUID } from "node:crypto";
import { mkdir, readdir, rmdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { z } from "zod";
import * as schema from "../db/schema.js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { communitiesSchema, communitySchema } from "../../../../libs/contracts/src/community.js";
import { memberDirectorySchema } from "../../../../libs/contracts/src/members.js";
import { profileDateSettingsSchema } from "../../../../libs/contracts/src/profile-dates.js";
import { community, user } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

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

async function dateSettings(testApp: TestApp, communityId: string, cookie: string) {
  const response = await testApp.request(`/api/communities/${communityId}/profile-dates/settings`, { cookie });
  expect(response.status).toBe(200);
  return profileDateSettingsSchema.parse(await response.json());
}

it("seeds verified examples once, preserves edits, and enters normal isolated memberships", async () => {
  expect((await app.request("/api/dev/demo")).status).toBe(200);
  expect((await app.request("/api/dev/demo/seed", { method: "POST" })).status).toBe(200);
  expect(app.db.select().from(user).all()).toHaveLength(12);
  expect(app.db.select().from(user).all().every((row) => row.emailVerified && row.email.endsWith(".test"))).toBe(true);
  const alex = await enter("alex");
  const rows = communitiesSchema.parse(await (await app.request("/api/me/communities", { cookie: alex })).json());
  expect(rows).toHaveLength(2);
  expect(rows.map((row) => row.membership)).toEqual(expect.arrayContaining([
    { displayName: "Alex", role: "owner" }, { displayName: "A. Rivers", role: "member" },
  ]));
  const first = rows.find((row) => row.membership.role === "owner");
  const second = rows.find((row) => row.membership.role === "member");
  if (!first || !second) throw new Error("Expected both communities");
  const directory = memberDirectorySchema.parse(await (await app.request("/api/communities/" + first.id + "/members", { cookie: alex })).json());
  expect(directory.members).toHaveLength(11);
  const folded = directory.members.map(({ displayName }) => displayName.trim().toLowerCase());
  expect(new Set(folded).size).toBe(folded.length);
  expect(directory.members.filter(({ owner }) => owner).map(({ displayName }) => displayName)).toEqual(["Alex"]);
  const tableDates = await dateSettings(app, first.id, alex);
  expect(tableDates.fields.map(({ name, format }) => ({ name, format }))).toEqual([
    { name: "Birthday", format: "month-day" }, { name: "Joined the Table", format: "full-date" },
  ]);
  expect(tableDates.layout).toEqual({ fieldIds: tableDates.fields.map(({ id }) => id), sections: [] });
  const birthday = tableDates.fields.find(({ name }) => name === "Birthday");
  if (!birthday) throw new Error("Expected Birthday field");
  const editedDates = await app.request(`/api/communities/${first.id}/profile-dates/settings`, { method: "PUT", cookie: alex, json: {
    expectedRevision: tableDates.revision,
    fields: tableDates.fields.map((field) => field.id === birthday.id ? { ...field, archived: true } : field),
    layout: { fieldIds: tableDates.layout.fieldIds.filter((id) => id !== birthday.id), sections: [] },
  } });
  expect(editedDates.status).toBe(200);
  app.db.update(community).set({ name: "My edited example" }).where(eq(community.id, first.id)).run();
  expect((await app.request("/api/dev/demo/seed", { method: "POST" })).status).toBe(200);
  expect(app.db.select().from(community).where(eq(community.id, first.id)).get()?.name).toBe("My edited example");
  expect(await dateSettings(app, first.id, alex)).toEqual(profileDateSettingsSchema.parse(await editedDates.json()));
  const casey = await enter("casey");
  expect((await app.request("/api/communities/" + second.slug, { cookie: casey })).status).toBe(404);
  const blair = await enter("blair");
  const trailDates = await dateSettings(app, second.id, blair);
  const firstHike = trailDates.fields.find(({ name, format }) => name === "First Hike" && format === "full-date");
  const trailAnniversary = trailDates.fields.find(({ name, format }) => name === "Trail Anniversary" && format === "month-day");
  if (!firstHike || !trailAnniversary) throw new Error("Expected both trail dates");
  expect(trailDates.layout.fieldIds).toEqual([firstHike.id]);
  expect(trailDates.layout.sections).toMatchObject([{
    name: "Trail milestones", icon: "flag", fieldIds: [], subsections: [{ name: "Traditions", fieldIds: [trailAnniversary.id] }],
  }]);
  expect(app.db.select().from(schema.profileDateEntry).all()).toEqual([]);
  const blairRows = communitiesSchema.parse(await (await app.request("/api/me/communities", { cookie: blair })).json());
  expect(blairRows.map((row) => row.membership.role)).toEqual(["owner"]);
  expect((await app.request("/api/dev/demo/enter/other", { method: "POST" })).status).toBe(404);
  expect((await app.request("/api/dev/demo/reset", { method: "POST", headers: { origin: "http://evil.test" } })).status).toBe(403);
  app.db.run(sql`CREATE TRIGGER fail_demo BEFORE INSERT ON membership BEGIN SELECT RAISE(ABORT, 'rollback'); END`);
  expect((await app.request("/api/dev/demo/reset", { method: "POST" })).status).toBe(500);
  expect((await app.request("/api/session", { cookie: alex })).status).toBe(200);
  app.db.run(sql`DROP TRIGGER fail_demo`);
  await app.register("extra@example.test");
  const extra = await app.signIn("extra@example.test");
  app.inbox.messages.push({ to: "old@example.test", subject: "Old invitation", text: "old" });
  expect((await app.request("/api/dev/demo/reset", { method: "POST" })).status).toBe(200);
  expect((await app.request("/api/session", { cookie: alex })).status).toBe(401);
  expect((await app.request("/api/session", { cookie: extra })).status).toBe(401);
  expect(app.inbox.messages).toEqual([]);
  expect(app.db.select().from(user).all()).toHaveLength(12);
  expect(app.db.select().from(community).all().some((row) => row.id === first.id)).toBe(false);
  expect((await app.request("/api/session", { cookie: await enter("alex") })).status).toBe(200);
});

it("has no demo endpoints in ordinary development or production", async () => {
  for (const local of [true, false]) {
    const ordinary = await openTestApp({ local });
    try {
      for (const path of ["", "/seed", "/reset", "/enter/alex"]) {
        expect((await ordinary.request("/api/dev/demo" + path, { method: path ? "POST" : "GET" })).status).toBe(404);
      }
    } finally { await ordinary.close(); }
  }
});


it("resets created domain data, removes old logos, and rejects old invitation tokens", async () => {
  await app.request("/api/dev/demo/reset", { method: "POST" });
  const cookie = await enter("alex");
  const communities = communitiesSchema.parse(await (await app.request("/api/me/communities", { cookie })).json());
  const owned = communities.find((row) => row.membership.role === "owner");
  if (!owned) throw new Error("Expected owner community");
  const base = "/api/communities/" + owned.id;
  const settings = await dateSettings(app, owned.id, cookie);
  const birthday = settings.fields.find(({ name }) => name === "Birthday");
  if (!birthday) throw new Error("Expected Birthday field");
  expect((await app.request(base + "/profile-dates/me/" + birthday.id, { method: "PUT", cookie, json: {
    expectedRevision: settings.revision, expectedVersion: 0, value: "10-13", shared: true,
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
  expect(app.db.select().from(schema.threadOutcome).all()).toHaveLength(1);
  expect((await app.request(base + "/chat/community/messages", {
    cookie, json: { threadId: topic.id }, headers: { "idempotency-key": randomUUID() },
  })).status).toBe(201);
  expect(app.db.select().from(schema.chatMessageThread).all()).toHaveLength(1);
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
    cookie: await enter("casey"), method: "PUT", headers: { "idempotency-key": randomUUID() }, json: {
      answer: "yes", participationMode: "in-person", shareAttendance: true, proposalRevision: 1, expectedRsvpVersion: 0,
    },
  })).status).toBe(200);
  expect((await app.request(base + "/meetups/" + meetup.id + "/cancel", {
    cookie, headers: { "idempotency-key": randomUUID() }, json: { expectedVersion: 1 },
  })).status).toBe(200);
  expect(app.db.select().from(schema.meetupChangeNotice).all()).toHaveLength(1);
  const orphan = randomUUID() + ".webp";
  await writeFile(join(app.directory, "logos", orphan), "orphaned upload");
  await writeFile(join(app.directory, "logos", "keep.txt"), "unrelated local file");
  expect(await readdir(join(app.directory, "logos"))).toHaveLength(3);
  expect((await app.request("/api/dev/demo/reset", { method: "POST" })).status).toBe(200);
  expect(await readdir(join(app.directory, "logos"))).toEqual(["keep.txt"]);
  for (const table of [schema.chatMessageThread, schema.chatMessage, schema.threadOutcome, schema.reply, schema.thread, schema.invitation, schema.communityLogo, schema.meetupChangeNotice, schema.meetupRsvp, schema.meetupMutation, schema.meetup]) {
    expect(app.db.select().from(table).all()).toEqual([]);
  }
  const next = await enter("alex");
  expect(app.db.select().from(schema.profileDateEntry).all()).toEqual([]);
  const fresh = communitiesSchema.parse(await (await app.request("/api/me/communities", { cookie: next })).json())
    .find((row) => row.membership.role === "owner");
  if (!fresh) throw new Error("Expected fresh owner community");
  const freshDates = await dateSettings(app, fresh.id, next);
  expect(freshDates.fields.map(({ name }) => name)).toEqual(["Birthday", "Joined the Table"]);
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
    await existing.register("alex@demo.example.test");
    const cookie = await existing.signIn("alex@demo.example.test");
    const draft = { name: "The Sunday Table", purpose: "My own community", guidelines: "My own rules", displayName: "Original owner", theme: "ink" };
    expect((await existing.request("/api/communities", { cookie, json: draft, headers: { "idempotency-key": randomUUID() } })).status).toBe(201);
    expect((await existing.request("/api/dev/demo/seed", { method: "POST" })).status).toBe(200);
    expect(existing.db.select().from(user).all()).toHaveLength(13);
    expect(existing.db.select().from(community).all()).toHaveLength(3);
    expect(existing.db.select().from(community).where(eq(community.slug, "the-sunday-table")).get()?.purpose).toBe("My own community");
    const entered = await existing.request("/api/dev/demo/enter/alex", { method: "POST" });
    expect(entered.status).toBe(200);
    const session = entered.headers.getSetCookie().find((value) => value.startsWith("folkstead-demo-test.session_token="));
    if (!session) throw new Error("Expected fixture session");
    const demoCookie = session.split(";", 1).join("");
    const rows = communitiesSchema.parse(await (await existing.request("/api/me/communities", { cookie: demoCookie })).json());
    expect(rows).toHaveLength(2);
    expect(rows.some((row) => row.purpose === "My own community")).toBe(false);
    const fixture = rows.find((row) => row.membership.role === "owner");
    if (!fixture) throw new Error("Expected demo fixture community");
    expect(fixture.slug).toBe("the-sunday-table-" + fixture.id);
    const lookalike = communitySchema.parse(await (await existing.request("/api/communities", {
      cookie: demoCookie, json: draft, headers: { "idempotency-key": randomUUID() },
    })).json());
    expect(lookalike.slug).toBe("the-sunday-table-" + lookalike.id);
    const casey = existing.db.select().from(schema.verification).where(eq(schema.verification.identifier, "demo:casey")).get();
    if (!casey) throw new Error("Expected Casey fixture identity");
    existing.db.insert(schema.membership).values({ id: randomUUID(), communityId: lookalike.id, accountId: casey.value,
      displayName: "Casey", role: "member", createdAt: new Date() }).run();
    existing.db.delete(schema.profileDateSettings).where(eq(schema.profileDateSettings.communityId, fixture.id)).run();
    expect((await existing.request("/api/dev/demo/seed", { method: "POST" })).status).toBe(200);
    expect(existing.db.select().from(user).all()).toHaveLength(13);
    expect((await dateSettings(existing, fixture.id, demoCookie)).fields.map(({ name }) => name))
      .toEqual(["Birthday", "Joined the Table"]);
    const unrelated = existing.db.select().from(community).where(eq(community.slug, "the-sunday-table")).get();
    if (!unrelated) throw new Error("Expected user's original community");
    expect(await dateSettings(existing, unrelated.id, cookie)).toEqual({ revision: 0, fields: [], layout: { fieldIds: [], sections: [] } });
    expect(await dateSettings(existing, lookalike.id, demoCookie)).toEqual(await dateSettings(existing, unrelated.id, cookie));
  } finally { await existing.close(); }
});
