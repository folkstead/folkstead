import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it } from "vitest";
import { z } from "zod";
import { chatPhotoHourlyLimit, chatPhotoMaxBytes, chatSearchPageSchema } from "#chat/contracts";
import { chatMessageSchema, chatPageSchema, chatPhotosOffCode, chatPhotoUploadSchema } from "../../../../libs/contracts/src/chat.js";
import { chatReportDetailSchema, chatReportReceiptSchema } from "#chat/contracts";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { chatMessageReport, chatPhoto, chatReadPosition } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let owner: string;
let member: string;
let watcher: string;
let outsider: string;
let communityId: string;
let otherCommunityId: string;
let memberId: string;

async function createCommunity(name: string, cookie: string) {
  const response = await app.request("/api/communities", {
    cookie, headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Share photos", guidelines: "Be kind.", theme: "grove", displayName: "Owner of " + name },
  });
  return communitySchema.parse(await response.json()).id;
}

function addMember(email: string, displayName: string) {
  const account = app.db.select().from(user).where(eq(user.email, email)).get();
  if (!account) throw new Error("Missing account " + email);
  const id = randomUUID();
  app.db.insert(membership).values({ id, communityId, accountId: account.id, displayName, role: "member", createdAt: new Date() }).run();
  return id;
}

beforeAll(async () => {
  app = await openTestApp();
  const emails = ["photo-owner", "photo-member", "photo-watcher", "photo-outsider"].map((name) => name + "@example.test");
  for (const email of emails) await app.register(email);
  owner = await app.signIn(emails[0] ?? "");
  member = await app.signIn(emails[1] ?? "");
  watcher = await app.signIn(emails[2] ?? "");
  outsider = await app.signIn(emails[3] ?? "");
  communityId = await createCommunity("Photo community", owner);
  otherCommunityId = await createCommunity("Other photo community", outsider);
  memberId = addMember(emails[1] ?? "", "Member");
  addMember(emails[2] ?? "", "Watcher");
});
afterAll(async () => app?.close());

const base = (id = communityId) => `/api/communities/${id}/chat/community`;
const files = (id = communityId) => {
  const directory = join(app.directory, "chat-photos", id);
  return existsSync(directory) ? readdirSync(directory) : [];
};
const jpeg = (width: number, height: number, orientation?: number) => {
  const image = sharp({ create: { width, height, channels: 3, background: { r: 200, g: 40, b: 40 } } });
  return (orientation ? image.jpeg().withExif({ IFD0: { Copyright: "Secret camera" } }).withMetadata({ orientation }) : image.jpeg()).toBuffer();
};
const bytes = (data: Buffer) => new Uint8Array(data);

function upload(data: Uint8Array<ArrayBuffer>, cookie = member, key: string = randomUUID(), id = communityId) {
  return app.request(`/api/communities/${id}/chat/community/photos`, { cookie, body: data, headers: { "idempotency-key": key, "content-type": "image/jpeg" } });
}
async function stage(data?: Buffer, cookie = member) {
  const response = await upload(bytes(data ?? await jpeg(40, 20)), cookie);
  expect(response.status).toBe(201);
  return chatPhotoUploadSchema.parse(await response.json());
}
function send(json: object, cookie = member, key: string = randomUUID()) {
  return app.request(base() + "/messages", { cookie, headers: { "idempotency-key": key }, json });
}
async function sendPhoto(body = "", cookie = member, extra: object = {}) {
  const photo = await stage(undefined, cookie);
  const response = await send({ body, photoId: photo.id, ...extra }, cookie);
  expect(response.status).toBe(201);
  return chatMessageSchema.parse(await response.json());
}
const code = async (response: Response) => z.looseObject({ code: z.string().optional() }).parse(await response.json()).code;
const photoPath = (messageId: string, id = communityId) => `/api/communities/${id}/chat/community/messages/${messageId}/photo`;

it("stores a re-encoded photo with its size and sends it with a caption", async () => {
  const photo = await stage(await jpeg(3000, 2000));
  expect(photo).toMatchObject({ width: 1600, height: 1067 });
  const sent = await send({ body: "At the lake", photoId: photo.id });
  expect(sent.status).toBe(201);
  const created = chatMessageSchema.parse(await sent.json());
  expect(created).toMatchObject({ body: "At the lake", photo: { width: 1600, height: 1067 } });
  const image = await app.request(photoPath(created.id), { cookie: owner });
  expect(image.status).toBe(200);
  expect(image.headers.get("content-type")).toBe("image/webp");
  expect(image.headers.get("cache-control")).toContain("private");
  expect(image.headers.get("cache-control")).not.toContain("public");
  expect(await sharp(Buffer.from(await image.arrayBuffer())).metadata()).toMatchObject({ format: "webp", width: 1600, height: 1067 });
});

it("never enlarges, turns the photo upright, and strips metadata", async () => {
  const small = await stage(await jpeg(40, 20));
  expect(small).toMatchObject({ width: 40, height: 20 });
  const turned = await stage(await jpeg(40, 20, 6));
  expect(turned).toMatchObject({ width: 20, height: 40 });
  const row = app.db.select().from(chatPhoto).where(eq(chatPhoto.id, turned.id)).get();
  if (!row) throw new Error("Missing photo row");
  const stored = readFileSync(join(app.directory, "chat-photos", communityId, row.storageKey + ".webp"));
  const meta = await sharp(stored).metadata();
  expect(meta.exif).toBeUndefined();
  expect(stored.includes(Buffer.from("Secret camera"))).toBe(false);
  expect(row.storageKey).toMatch(/^[0-9a-f-]{36}$/);
});

it("accepts a photo alone and refuses a message with no content or two attachments", async () => {
  const alone = await sendPhoto();
  expect(alone.body).toBeNull();
  const photo = await stage();
  expect((await send({ body: "", photoId: photo.id, meetupId: randomUUID() })).status).toBe(400);
  expect((await send({ body: "" })).status).toBe(400);
  expect((await send({ body: "x", photoId: randomUUID() })).status).toBe(404);
});

it("refuses a non-image, an empty body, and a photo over 8 MB with clear errors", async () => {
  const text = await upload(new TextEncoder().encode("not an image"));
  expect(text.status).toBe(400);
  expect(await code(text)).toBe("INVALID_CHAT_PHOTO");
  expect((await upload(new Uint8Array(0))).status).toBe(400);
  const svg = await upload(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg' width='4' height='4'/>"));
  expect(svg.status).toBe(400);
  const large = await upload(new Uint8Array(chatPhotoMaxBytes + 1));
  expect(large.status).toBe(413);
  expect(await code(large)).toBe("CHAT_PHOTO_TOO_LARGE");
});

it("serves a photo only to members who can read its message", async () => {
  const sent = await sendPhoto("Members only");
  expect((await app.request(photoPath(sent.id), { cookie: watcher })).status).toBe(200);
  const other = await app.request(photoPath(sent.id), { cookie: outsider });
  expect(other.status).toBe(404);
  expect(await code(other)).toBe("CHAT_PHOTO_NOT_FOUND");
  const missing = await app.request(photoPath(randomUUID()), { cookie: owner });
  expect(missing.status).toBe(404);
  expect(await code(missing)).toBe("CHAT_PHOTO_NOT_FOUND");
  expect((await app.request(photoPath(sent.id))).status).toBe(401);
  // The same message id asked for inside another community the member belongs to is not found either.
  expect((await app.request(photoPath(sent.id, otherCommunityId), { cookie: outsider })).status).toBe(404);
  expect((await app.request(`/api/communities/${communityId}/chat/announcements/messages/${sent.id}/photo`, { cookie: owner })).status).toBe(404);
  expect((await upload(bytes(await jpeg(8, 8)), outsider)).status).toBe(404);
  // A photo cannot be attached by someone who did not upload it.
  const staged = await stage();
  expect((await send({ body: "stolen", photoId: staged.id }, watcher)).status).toBe(404);
});

it("hides the photo from a member whose history starts after the message", async () => {
  const sent = await sendPhoto("Before the floor");
  const watcherMember = app.db.select().from(membership).where(eq(membership.displayName, "Watcher")).get();
  if (!watcherMember) throw new Error("Missing watcher");
  app.db.insert(chatReadPosition).values({
    communityId, feed: "community", memberId: watcherMember.id, sequence: 0, historyFloor: sent.sequence, updatedAt: new Date(),
  }).run();
  expect((await app.request(photoPath(sent.id), { cookie: watcher })).status).toBe(404);
  expect((await app.request(photoPath(sent.id), { cookie: owner })).status).toBe(200);
  app.db.delete(chatReadPosition).where(eq(chatReadPosition.memberId, watcherMember.id)).run();
});

it("returns the same photo and message when a send is retried", async () => {
  const before = files().length;
  const data = bytes(await jpeg(64, 48));
  const uploadKey = randomUUID();
  const first = chatPhotoUploadSchema.parse(await (await upload(data, member, uploadKey)).json());
  const second = chatPhotoUploadSchema.parse(await (await upload(data, member, uploadKey)).json());
  expect(second).toEqual(first);
  expect(files()).toHaveLength(before + 1);
  expect((await upload(bytes(await jpeg(10, 10)), member, uploadKey)).status).toBe(409);
  const key = randomUUID();
  const a = chatMessageSchema.parse(await (await send({ body: "Once", photoId: first.id }, member, key)).json());
  const b = chatMessageSchema.parse(await (await send({ body: "Once", photoId: first.id }, member, key)).json());
  expect(b.id).toBe(a.id);
  expect(app.db.select().from(chatPhoto).where(eq(chatPhoto.messageId, a.id)).all()).toHaveLength(1);
  expect((await send({ body: "Twice", photoId: first.id })).status).toBe(404);
});

it("keeps one photo when a retry arrives while the first upload is still being stored", async () => {
  const before = files().length;
  const data = bytes(await jpeg(640, 480));
  const key = randomUUID();
  const answers = await Promise.all([upload(data, member, key), upload(data, member, key)]);
  expect(answers.map(({ status }) => status)).toEqual([201, 201]);
  const [first, second] = await Promise.all(answers.map(async (answer) => chatPhotoUploadSchema.parse(await answer.json())));
  expect(second).toEqual(first);
  expect(files()).toHaveLength(before + 1);
});

it("hides photos already sent while the owner has photos off, refuses new ones, and returns the same photos with the switch", async () => {
  const captioned = await sendPhoto("Stays as text");
  const alone = await sendPhoto();
  const quoting = chatMessageSchema.parse(await (await send({ body: "Quoting the photo", quoteMessageId: alone.id })).json());
  const before = Buffer.from(await (await app.request(photoPath(alone.id), { cookie: watcher })).arrayBuffer());
  const elsewhere = await app.request(`/api/communities/${otherCommunityId}/chat/community/photos`, {
    cookie: outsider, body: bytes(await jpeg(8, 8)), headers: { "idempotency-key": randomUUID(), "content-type": "image/jpeg" },
  });
  expect(elsewhere.status).toBe(201);
  const staged = await stage();
  const feature = `/api/communities/${communityId}/features/chat-photos`;
  expect((await app.request(feature, { cookie: member, method: "PATCH", json: { mode: "off", expectedMode: "on" } })).status).toBe(404);
  expect((await app.request(feature, { cookie: owner, method: "PATCH", json: { mode: "off", expectedMode: "on" } })).status).toBe(200);
  try {
    const refused = await upload(bytes(await jpeg(8, 8)));
    expect([refused.status, await code(refused)]).toEqual([404, chatPhotosOffCode]);
    const late = await send({ body: "late", photoId: staged.id });
    expect([late.status, await code(late)]).toEqual([404, chatPhotosOffCode]);
    expect((await send({ body: "plain text still works" })).status).toBe(201);
    for (const id of [captioned.id, alone.id]) {
      const image = await app.request(photoPath(id), { cookie: watcher });
      expect([image.status, await code(image)]).toEqual([404, "CHAT_PHOTO_NOT_FOUND"]);
    }
    const page = chatPageSchema.parse(await (await app.request(base() + "/messages", { cookie: member })).json());
    expect(page.photosEnabled).toBe(false);
    const byId = new Map(page.items.map((item) => [item.id, item]));
    expect(byId.get(captioned.id)).toMatchObject({ body: "Stays as text", photo: null, photoHidden: true });
    // A message that was only a photo keeps its place and says its photo is hidden.
    expect(byId.get(alone.id)).toMatchObject({ sequence: alone.sequence, body: null, photo: null, photoHidden: true });
    expect(byId.get(quoting.id)?.quote).toMatchObject({ messageId: alone.id, body: null, unavailable: true });
    // The other community keeps its own photos.
    expect(chatPageSchema.parse(await (await app.request(base(otherCommunityId) + "/messages", { cookie: outsider })).json()).photosEnabled).toBe(true);
  } finally {
    expect((await app.request(feature, { cookie: owner, method: "PATCH", json: { mode: "on", expectedMode: "off" } })).status).toBe(200);
  }
  const back = chatPageSchema.parse(await (await app.request(base() + "/messages", { cookie: member })).json());
  expect(back.photosEnabled).toBe(true);
  const returned = new Map(back.items.map((item) => [item.id, item]));
  expect(returned.get(alone.id)?.photo).toEqual(alone.photo);
  expect(returned.get(alone.id)?.photoHidden).toBeUndefined();
  expect(returned.get(quoting.id)?.quote).toMatchObject({ unavailable: false });
  const after = Buffer.from(await (await app.request(photoPath(alone.id), { cookie: watcher })).arrayBuffer());
  expect(after.equals(before)).toBe(true);
  expect((await send({ body: "Sent once photos are back", photoId: staged.id })).status).toBe(201);
});

it("quotes a photo by its caption or as Photo, and searches captions", async () => {
  const captioned = await sendPhoto("Sunset needle");
  const bare = await sendPhoto();
  const quoted = chatMessageSchema.parse(await (await send({ body: "Nice", quoteMessageId: bare.id }, owner)).json());
  expect(quoted.quote?.body).toBe("Photo");
  const captionQuote = chatMessageSchema.parse(await (await send({ body: "Wow", quoteMessageId: captioned.id }, owner)).json());
  expect(captionQuote.quote?.body).toBe("Sunset needle");
  const found = chatSearchPageSchema.parse(await (await app.request(`/api/communities/${communityId}/chat/search?q=sunset%20needle`, { cookie: owner })).json());
  expect(found.items.map(({ id }) => id)).toEqual([captioned.id]);
  expect(found.items[0]?.photo).toMatchObject({ width: 40, height: 20 });
});

it("deletes the file when a photo message is removed and exposes no photo afterwards", async () => {
  const sent = await sendPhoto("Remove me");
  const row = app.db.select().from(chatPhoto).where(eq(chatPhoto.messageId, sent.id)).get();
  if (!row) throw new Error("Missing photo row");
  const file = join(app.directory, "chat-photos", communityId, row.storageKey + ".webp");
  expect(existsSync(file)).toBe(true);
  const removed = await app.request(base() + `/messages/${sent.id}`, {
    cookie: member, method: "DELETE", headers: { "idempotency-key": randomUUID() }, json: { expectedVersion: 1, operationKey: randomUUID() },
  });
  expect(removed.status).toBe(200);
  expect(chatMessageSchema.parse(await removed.json())).toMatchObject({ removed: true, photo: null });
  expect(existsSync(file)).toBe(false);
  expect((await app.request(photoPath(sent.id), { cookie: owner })).status).toBe(404);
});

it("discards an upload no message claims once it is a day old", async () => {
  const stagedPhoto = await stage();
  const row = app.db.select().from(chatPhoto).where(eq(chatPhoto.id, stagedPhoto.id)).get();
  if (!row) throw new Error("Missing photo row");
  const file = join(app.directory, "chat-photos", communityId, row.storageKey + ".webp");
  expect(existsSync(file)).toBe(true);
  app.db.update(chatPhoto).set({ createdAt: new Date(Date.now() - 25 * 3_600_000) }).where(eq(chatPhoto.id, row.id)).run();
  await app.restart();
  expect(existsSync(file)).toBe(false);
  expect((await send({ body: "late", photoId: stagedPhoto.id })).status).toBe(404);
});

it("shows reviewers a reported photo for its evidence window, even after the message is removed", async () => {
  const sent = await sendPhoto("Reported words");
  const reportKey = randomUUID();
  const submitted = await app.request(base() + `/messages/${sent.id}/reports`, {
    cookie: watcher, headers: { "idempotency-key": reportKey }, json: { expectedMessageVersion: 1, reason: "Not welcome" },
  });
  expect(submitted.status).toBe(201);
  const receipt = chatReportReceiptSchema.parse(await submitted.json());
  const removed = await app.request(base() + `/messages/${sent.id}`, {
    cookie: member, method: "DELETE", json: { expectedVersion: 1, operationKey: randomUUID() },
  });
  expect(removed.status).toBe(200);
  const row = app.db.select().from(chatPhoto).where(eq(chatPhoto.messageId, sent.id)).get();
  if (!row) throw new Error("Missing photo row");
  expect(existsSync(join(app.directory, "chat-photos", communityId, row.storageKey + ".webp"))).toBe(true);
  const reports = `/api/communities/${communityId}/chat/reports/${receipt.id}`;
  const detail = chatReportDetailSchema.parse(await (await app.request(reports, { cookie: owner })).json());
  expect(detail.evidence).toMatchObject({ text: "Reported words", photo: { width: 40, height: 20 } });
  const image = await app.request(reports + "/photo", { cookie: owner });
  expect(image.status).toBe(200);
  expect(image.headers.get("content-type")).toBe("image/webp");
  expect((await app.request(reports + "/photo", { cookie: member })).status).toBe(404);
  expect((await app.request(reports + "/photo", { cookie: outsider })).status).toBe(404);
  // Once the evidence expires, the photo is unreachable and its file is removed.
  app.db.update(chatMessageReport).set({ expiresAt: new Date(Date.now() - 1_000) }).where(eq(chatMessageReport.id, receipt.id)).run();
  app.db.update(chatPhoto).set({ retainUntil: new Date(Date.now() - 1_000) }).where(eq(chatPhoto.id, row.id)).run();
  expect((await app.request(reports + "/photo", { cookie: owner })).status).toBe(404);
  await app.restart();
  expect(existsSync(join(app.directory, "chat-photos", communityId, row.storageKey + ".webp"))).toBe(false);
});

it("answers 429 after 30 uploads in an hour and counts only the last hour", async () => {
  const photographer = memberId;
  const now = Date.now();
  const existing = app.db.select().from(chatPhoto).where(eq(chatPhoto.uploaderId, photographer)).all()
    .filter((photo) => photo.createdAt.getTime() > now - 3_600_000).length;
  for (let index = existing; index < chatPhotoHourlyLimit; index += 1) {
    app.db.insert(chatPhoto).values({
      id: randomUUID(), communityId, uploaderId: photographer, operationKey: randomUUID(), fingerprint: "x", storageKey: randomUUID(),
      width: 1, height: 1, createdAt: new Date(now - 60_000), discardedAt: new Date(now), fileRemovedAt: new Date(now),
    }).run();
  }
  const limited = await upload(bytes(await jpeg(8, 8)));
  expect(limited.status).toBe(429);
  expect(await code(limited)).toBe("CHAT_PHOTO_RATE_LIMITED");
  expect((await upload(bytes(await jpeg(8, 8)), watcher)).status).toBe(201);
  app.db.update(chatPhoto).set({ createdAt: new Date(now - 2 * 3_600_000) }).where(eq(chatPhoto.uploaderId, photographer)).run();
  expect((await upload(bytes(await jpeg(8, 8)))).status).toBe(201);
});

it("removes unclaimed uploads that are a day old while the server keeps running", async () => {
  const abandoned = await stage();
  const row = app.db.select().from(chatPhoto).where(eq(chatPhoto.id, abandoned.id)).get();
  if (!row) throw new Error("Missing photo row");
  const file = join(app.directory, "chat-photos", communityId, row.storageKey + ".webp");
  app.db.update(chatPhoto).set({ createdAt: new Date(Date.now() - 25 * 3_600_000) }).where(eq(chatPhoto.id, row.id)).run();
  await stage(undefined, watcher);
  expect(existsSync(file)).toBe(false);
});
