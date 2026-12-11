import { randomUUID } from "node:crypto";
import { mkdir, readdir, rmdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { z } from "zod";
import * as schema from "../db/schema.js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { communitiesSchema } from "../../../../libs/contracts/src/community.js";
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

it("seeds verified examples once, preserves edits, and enters normal isolated memberships", async () => {
  expect((await app.request("/api/dev/demo")).status).toBe(200);
  expect((await app.request("/api/dev/demo/seed", { method: "POST" })).status).toBe(200);
  expect(app.db.select().from(user).all()).toHaveLength(3);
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
  app.db.update(community).set({ name: "My edited example" }).where(eq(community.id, first.id)).run();
  expect((await app.request("/api/dev/demo/seed", { method: "POST" })).status).toBe(200);
  expect(app.db.select().from(community).where(eq(community.id, first.id)).get()?.name).toBe("My edited example");
  const casey = await enter("casey");
  expect((await app.request("/api/communities/" + second.slug, { cookie: casey })).status).toBe(404);
  const blair = await enter("blair");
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
  expect(app.db.select().from(user).all()).toHaveLength(3);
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
  const logo = await sharp({ create: { width: 8, height: 8, channels: 3, background: "green" } }).png().toBuffer();
  expect((await app.request(base + "/logo", { method: "PUT", cookie, body: new Uint8Array(logo), headers: { "content-type": "image/png" } })).status).toBe(204);
  const idSchema = z.object({ id: z.uuid() });
  const topic = idSchema.parse(await (await app.request(base + "/threads", {
    cookie, json: { title: "A demo topic", body: "Only the sandbox." }, headers: { "idempotency-key": randomUUID() },
  })).json());
  expect((await app.request(base + "/threads/" + topic.id + "/replies", {
    cookie, json: { body: "A reply" }, headers: { "idempotency-key": randomUUID() },
  })).status).toBe(201);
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
  const orphan = randomUUID() + ".webp";
  await writeFile(join(app.directory, "logos", orphan), "orphaned upload");
  await writeFile(join(app.directory, "logos", "keep.txt"), "unrelated local file");
  expect(await readdir(join(app.directory, "logos"))).toHaveLength(3);
  expect((await app.request("/api/dev/demo/reset", { method: "POST" })).status).toBe(200);
  expect(await readdir(join(app.directory, "logos"))).toEqual(["keep.txt"]);
  for (const table of [schema.reply, schema.thread, schema.invitation, schema.communityLogo, schema.meetupRsvp, schema.meetupMutation, schema.meetup]) {
    expect(app.db.select().from(table).all()).toEqual([]);
  }
  const next = await enter("alex");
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
    expect(existing.db.select().from(user).all()).toHaveLength(4);
    expect(existing.db.select().from(community).all()).toHaveLength(3);
    expect(existing.db.select().from(community).where(eq(community.slug, "the-sunday-table")).get()?.purpose).toBe("My own community");
    const entered = await existing.request("/api/dev/demo/enter/alex", { method: "POST" });
    expect(entered.status).toBe(200);
    const session = entered.headers.getSetCookie().find((value) => value.startsWith("folkstead-demo-test.session_token="));
    if (!session) throw new Error("Expected fixture session");
    const rows = communitiesSchema.parse(await (await existing.request("/api/me/communities", { cookie: session.split(";", 1).join("") })).json());
    expect(rows).toHaveLength(2);
    expect(rows.some((row) => row.purpose === "My own community")).toBe(false);
    expect((await existing.request("/api/dev/demo/seed", { method: "POST" })).status).toBe(200);
    expect(existing.db.select().from(user).all()).toHaveLength(4);
  } finally { await existing.close(); }
});
