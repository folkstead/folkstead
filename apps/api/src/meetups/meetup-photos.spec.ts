import { createECDH, randomBytes, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it } from "vitest";
import { z } from "zod";
import { activityPageSchema } from "#contracts/activity-log";
import { chatChangesSchema, chatMessageSchema, chatPageSchema } from "#contracts/chat";
import { chatReportDetailSchema, chatReportPreviewSchema, chatReportReceiptSchema } from "#contracts/chat-reports";
import { chatPhoto, meetup, meetupPhotoReport, pushDevice, pushJob } from "../db/schema.js";
import { noNotificationCategories } from "#contracts/notifications";
import { membership } from "#platform/api/schema";
import { openDirectFixture } from "../testing/direct-messages.js";
import type { DirectFixture, DirectName } from "../testing/direct-messages.js";
import { mailedLink } from "#platform/api-testing";

let fixture: DirectFixture;
let meetupId: string;
let image: Uint8Array<ArrayBuffer>;
const gallery = () => `/api/communities/${fixture.communityId}/meetups/${meetupId}/photos`;
const call = (name: DirectName, suffix = "", method = "GET", json?: object) => fixture.app.request(gallery() + suffix, {
  cookie: fixture.cookies[name], method, headers: { "idempotency-key": randomUUID() }, ...(json ? { json } : {}),
});
const upload = (name: DirectName, key: string, consent = true) => fixture.app.request(gallery(), {
  cookie: fixture.cookies[name], headers: { "idempotency-key": key, "content-type": "application/octet-stream", "x-photo-consent": String(consent) }, body: image,
});
const photoSchema = z.looseObject({ id: z.uuid() });

beforeAll(async () => {
  fixture = await openDirectFixture("meetup-photos", { push: () => Promise.resolve({ status: 201 }) });
  meetupId = randomUUID();
  const now = new Date();
  fixture.app.db.insert(meetup).values({
    id: meetupId, communityId: fixture.communityId, organizerId: fixture.member("alice").id,
    createOperationKey: randomUUID(), createFingerprint: "fixture", title: "Morning walk", description: "",
    startAt: new Date(now.getTime() + 60_000), planningZone: "UTC", durationMinutes: 60,
    mode: "in-person", location: "Garden", meetingUrl: "", status: "confirmed", createdAt: now, updatedAt: now,
  }).run();
  image = new Uint8Array(await sharp({ create: { width: 16, height: 8, channels: 3, background: "#689944" } }).png().toBuffer());
});

afterAll(async () => fixture?.close());

it("requires a confirmed start, explicit consent and an invited active membership for every photo read", async () => {
  const key = randomUUID();
  expect((await upload("bob", key)).status).toBe(409);
  const startAt = new Date();
  fixture.app.db.update(meetup).set({ startAt }).where(eq(meetup.id, meetupId)).run();
  fixture.app.db.update(membership).set({ createdAt: new Date(startAt.getTime() + 1) }).where(eq(membership.id, fixture.member("dave").id)).run();
  expect((await upload("bob", key, false)).status).toBe(400);
  expect((await call("dave")).status).toBe(404);
  const [first, second] = await Promise.all([upload("bob", key), upload("bob", key)]);
  expect([first.status, second.status]).toEqual([201, 201]);
  const photo = photoSchema.parse(await first.json());
  expect(photoSchema.parse(await second.json()).id).toBe(photo.id);
  const album = await call("alice");
  expect(album.status).toBe(200);
  expect(z.looseObject({ items: z.array(photoSchema) }).parse(await album.json()).items.map(({ id }) => id)).toEqual([photo.id]);
  expect((await call("alice", `/${photo.id}/content`)).headers.get("content-type")).toBe("image/webp");
  for (const name of ["dave", "other"] as const) {
    expect((await call(name, `/${photo.id}/content`)).status).toBe(404);
    expect((await call(name, `/${photo.id}/report-preview`)).status).toBe(404);
  }
  fixture.setStatus("carol", "revoked");
  expect((await call("carol", `/${photo.id}/content`)).status).toBe(404);
});

it("keeps a Gallery photo private in Chat cards, quotes, and changes, and withdraws it after removal", async () => {
  const { communityId } = fixture;
  const chatPath = `/api/communities/${communityId}/chat/community`;
  const photo = photoSchema.parse(await (await upload("bob", randomUUID())).json());
  const post = (name: DirectName, json: object) => fixture.app.request(chatPath + "/messages", {
    cookie: fixture.cookies[name], headers: { "idempotency-key": randomUUID() }, json,
  });
  expect((await post("dave", { meetupPhotoId: photo.id })).status).toBe(404);
  expect((await post("bob", { meetupPhotoId: photo.id, body: "Private title" })).status).toBe(400);
  const endpoint = `https://updates.push.services.mozilla.com/wpush/v2/${randomUUID()}`;
  for (const name of ["bob", "dave"] as const) {
    expect((await fixture.app.request("/api/notifications/device", {
      method: "PUT", cookie: fixture.cookies[name],
      json: { endpoint: endpoint + "-" + name, categories: { ...noNotificationCategories, communityChat: true, reactions: true },
        keys: { p256dh: createECDH("prime256v1").generateKeys().toString("base64url"), auth: randomBytes(16).toString("base64url") } },
    })).status).toBe(200);
  }
  const shared = await post("bob", { meetupPhotoId: photo.id });
  expect(shared.status).toBe(201);
  const sent = chatMessageSchema.parse(await shared.json());
  expect(sent.meetupPhoto).toMatchObject({ id: photo.id, meetupId, title: "Morning walk", available: true });
  expect((await fixture.app.request(`${chatPath}/messages/${sent.id}/reactions`, {
    method: "PUT", cookie: fixture.cookies.alice, json: { emoji: "like", active: true, operationKey: randomUUID() },
  })).status).toBe(200);
  expect(fixture.app.db.select().from(pushJob).all()).toEqual([]);
  for (const name of ["bob", "dave"] as const) fixture.app.db.delete(pushDevice).where(eq(pushDevice.endpoint, endpoint + "-" + name)).run();
  const quoteResponse = await post("alice", { body: "Thanks for sharing!", quoteMessageId: sent.id });
  expect(quoteResponse.status).toBe(201);
  const quote = chatMessageSchema.parse(await quoteResponse.json());

  const readChat = async (name: DirectName) => chatPageSchema.parse(await (await fixture.app.request(chatPath + "/messages", { cookie: fixture.cookies[name] })).json());
  const changes = async (name: DirectName, cursor: number) => chatChangesSchema.parse(await (await fixture.app.request(
    chatPath + "/changes?after=" + cursor, { cookie: fixture.cookies[name] },
  )).json());
  const dave = await readChat("dave");
  expect(dave.items.find(({ id }) => id === sent.id)?.meetupPhoto).toEqual({ available: false });
  expect(dave.items.find(({ id }) => id === quote.id)?.quote).toMatchObject({ body: null, unavailable: true });
  expect(dave.items.find(({ id }) => id === sent.id)?.author).toBeNull();
  expect(JSON.stringify(dave)).not.toMatch(new RegExp(`${photo.id}|${meetupId}|Morning walk`));
  const daveChanges = await changes("dave", 0);
  expect(daveChanges.changes.find(({ message }) => message.id === sent.id)?.message.meetupPhoto).toEqual({ available: false });
  expect(daveChanges.changes.find(({ message }) => message.id === quote.id)?.message.quote).toMatchObject({ body: null, unavailable: true });
  expect(JSON.stringify(daveChanges)).not.toMatch(new RegExp(`${photo.id}|${meetupId}|Morning walk`));

  expect((await call("alice", "/uploads", "PATCH", { open: false, expectedOpen: true })).status).toBe(200);
  expect((await upload("bob", randomUUID())).status).toBe(409);
  expect((await call("bob", `/${photo.id}/content`)).status).toBe(200);
  expect((await call("owner", "/uploads", "PATCH", { open: true, expectedOpen: false })).status).toBe(404);
  expect((await call("alice", "/uploads", "PATCH", { open: true, expectedOpen: false })).status).toBe(200);

  const toggle = (mode: "off" | "on") => fixture.app.request(`/api/communities/${communityId}/features/meetup-photos`, {
    method: "PATCH", cookie: fixture.cookies.owner, json: { mode, expectedMode: mode === "off" ? "on" : "off" },
  });
  expect((await toggle("off")).status).toBe(200);
  expect((await call("alice")).status).toBe(404);
  expect((await call("alice", `/${photo.id}/report-preview`)).status).toBe(404);
  expect((await call("alice", `/${photo.id}/content`)).status).toBe(404);
  expect((await readChat("alice")).items.find(({ id }) => id === sent.id)?.meetupPhoto).toEqual({ available: false });
  expect((await toggle("on")).status).toBe(200);

  fixture.setStatus("carol", "suspended");
  try {
    expect((await call("carol", `/${photo.id}/content`)).status).toBe(404);
    expect((await call("carol", `/${photo.id}/report-preview`)).status).toBe(404);
    expect((await fixture.app.request(chatPath + "/changes?after=0", { cookie: fixture.cookies.carol })).status).toBe(404);
  } finally {
    fixture.setStatus("carol", "active");
  }
  expect((await call("carol", `/${photo.id}`, "DELETE")).status).toBe(404);
  expect((await call("bob", `/${photo.id}`, "DELETE")).status).toBe(204);
  expect((await call("bob", `/${photo.id}/content`)).status).toBe(404);
  const changed = await changes("alice", daveChanges.nextCursor);
  expect(changed.changes.find(({ message }) => message.id === sent.id)?.message.meetupPhoto).toEqual({ available: false });
  expect((await readChat("alice")).items.find(({ id }) => id === quote.id)?.quote).toMatchObject({ body: null, unavailable: true });
});

it("retains report evidence for permitted reviewers after moderation removes the live photo, then expires it", async () => {
  const { app, communityId, cookies } = fixture;
  const photo = photoSchema.parse(await (await upload("bob", randomUUID())).json());
  const photoPath = "/" + photo.id;
  const reportData = chatReportPreviewSchema.parse(await (await call("alice", photoPath + "/report-preview")).json());
  expect(reportData).toMatchObject({ audience: "owners", evidenceDays: 30 });
  const submitted = await call("alice", photoPath + "/reports", "POST", {
    expectedMessageVersion: reportData.messageVersion, expectedAudience: reportData.audience, reason: "Please review the photo.",
  });
  expect(submitted.status).toBe(201);
  const report = chatReportReceiptSchema.parse(await submitted.json());
  expect(Date.parse(report.expiresAt) - Date.parse(report.submittedAt)).toBe(30 * 86_400_000);
  const reportPath = `/api/communities/${communityId}/chat/reports/${report.id}`;
  for (const name of ["alice", "bob", "other", "staff"] as const) {
    expect((await app.request(reportPath + "/photo", { cookie: cookies[name] })).status).toBe(404);
  }
  const detail = chatReportDetailSchema.parse(await (await app.request(reportPath, { cookie: cookies.owner })).json());
  expect(detail).toMatchObject({
    feed: "meetup-photo", evidence: { attachment: { kind: "meetup-photo", title: "Morning walk" }, photo: { width: 16, height: 8 } },
  });
  const ownerCreatedAt = fixture.member("owner").createdAt;
  const startAt = fixture.app.db.select({ startAt: meetup.startAt }).from(meetup).where(eq(meetup.id, meetupId)).get()?.startAt;
  if (!startAt) throw new Error("Missing test Meetup");
  // An administrator can moderate the exact reported photo without gaining access to the gallery.
  app.db.update(membership).set({ role: "admin" }).where(eq(membership.id, fixture.member("dave").id)).run();
  expect((await call("dave")).status).toBe(404);
  expect((await call("dave", photoPath + "/content")).status).toBe(404);
  expect((await call("dave", photoPath + "/report-preview")).status).toBe(404);
  expect((await app.request(reportPath + "/photo", { cookie: cookies.dave })).status).toBe(404);
  expect((await call("dave", photoPath, "DELETE", { reason: "Photo privacy" })).status).toBe(204);
  expect((await call("dave", photoPath, "DELETE", { reason: "Photo privacy" })).status).toBe(204);
  expect((await call("alice", photoPath + "/content")).status).toBe(404);
  expect((await app.request(reportPath + "/photo", { cookie: cookies.owner })).headers.get("content-type")).toBe("image/webp");
  app.db.update(membership).set({ createdAt: new Date(startAt.getTime() + 1) }).where(eq(membership.id, fixture.member("owner").id)).run();
  try {
    expect((await call("owner")).status).toBe(404);
    expect((await app.request(reportPath + "/photo", { cookie: cookies.owner })).status).toBe(200);
    const another = photoSchema.parse(await (await upload("bob", randomUUID())).json()).id;
    expect((await call("owner", "/" + another, "DELETE")).status).toBe(204);
  } finally {
    app.db.update(membership).set({ createdAt: ownerCreatedAt }).where(eq(membership.id, fixture.member("owner").id)).run();
  }
  const activity = activityPageSchema.parse(await (await app.request(`/api/communities/${communityId}/admin/activity/search`, {
    cookie: cookies.owner, json: { name: "Dave" },
  })).json());
  expect(activity.items.filter(({ kind }) => kind === "meetup-photo-removed")).toMatchObject([
    { actorName: "Dave", subjectName: "Bob", reason: "Photo privacy" },
  ]);

  const organizerPhoto = photoSchema.parse(await (await upload("bob", randomUUID())).json()).id;
  expect((await call("alice", "/" + organizerPhoto, "DELETE")).status).toBe(204);
  app.db.update(meetupPhotoReport).set({ expiresAt: new Date(Date.now() - 1) }).where(eq(meetupPhotoReport.id, report.id)).run();
  expect((await app.request(reportPath + "/photo", { cookie: cookies.owner })).status).toBe(404);
  const expired = chatReportDetailSchema.parse(await (await app.request(reportPath, { cookie: cookies.owner })).json());
  expect(expired).toMatchObject({ expired: true, evidence: null, reason: null });
});

it("withdraws a former member’s uploads and denies a new membership for an account that rejoins after start", async () => {
  const { app, communityId, cookies } = fixture;
  const original = fixture.member("carol");
  const photo = photoSchema.parse(await (await upload("carol", randomUUID())).json());
  const keep = photoSchema.parse(await (await upload("bob", randomUUID())).json());
  expect((await app.request(`/api/communities/${communityId}/members/${original.id}`, {
    cookie: cookies.owner, method: "DELETE", json: { reason: "member-request", expectedAccessVersion: original.accessVersion },
  })).status).toBe(204);
  expect(app.db.select().from(membership).where(eq(membership.id, original.id)).get())
    .toMatchObject({ accountId: null, displayName: "Former member", status: "revoked" });
  expect((await call("alice", `/${photo.id}/content`)).status).toBe(404);
  expect((await call("carol", `/${keep.id}/content`)).status).toBe(404);
  expect((await app.request(`/api/communities/${communityId}/invitations`, {
    cookie: cookies.owner, json: { email: fixture.email("carol") },
  })).status).toBe(201);
  const mail = app.inbox.messages.findLast(({ to }) => to === fixture.email("carol"));
  const token = mail && mailedLink(mail.text).pathname.split("/").at(-1);
  if (!token) throw new Error("Missing new invitation");
  expect((await app.request(`/api/invitations/${token}/accept`, {
    cookie: cookies.carol, json: { displayName: "Carol again", guidelinesAccepted: true, guidelines: "Be kind." },
  })).status).toBe(201);
  expect(fixture.member("carol").id).not.toBe(original.id);
  expect((await call("carol")).status).toBe(404);
  expect((await call("carol", `/${keep.id}/report-preview`)).status).toBe(404);
  expect((await call("carol", `/${keep.id}/content`)).status).toBe(404);
  expect((await call("alice", `/${keep.id}/content`)).status).toBe(200);
});

it("withdraws a cancelled Meetup’s live photos even with the photo feature off", async () => {
  const { app, communityId, cookies } = fixture;
  const photo = photoSchema.parse(await (await upload("bob", randomUUID())).json());
  const path = `/api/communities/${communityId}/meetups/${meetupId}/cancel`;
  const feature = `/api/communities/${communityId}/features/meetup-photos`;
  expect((await app.request(feature, { method: "PATCH", cookie: cookies.owner, json: { mode: "off", expectedMode: "on" } })).status).toBe(200);
  expect((await app.request(path, {
    cookie: cookies.alice, json: { expectedVersion: 1 }, headers: { "idempotency-key": randomUUID() },
  })).status).toBe(200);
  expect(app.db.select().from(chatPhoto).where(eq(chatPhoto.id, photo.id)).get()?.discardedAt).toBeInstanceOf(Date);
  expect((await app.request(feature, { method: "PATCH", cookie: cookies.owner, json: { mode: "on", expectedMode: "off" } })).status).toBe(200);
  expect((await call("alice", `/${photo.id}/content`)).status).toBe(404);
});
