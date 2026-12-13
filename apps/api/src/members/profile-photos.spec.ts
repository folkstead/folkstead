import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it } from "vitest";
import { z } from "zod";
import { chatPageSchema } from "../../../../libs/contracts/src/chat.js";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { profilePhotoSchema } from "../../../../libs/contracts/src/profile-photo.js";
import { memberDirectorySchema } from "#members/contracts";
import { selfProfileDatesSchema, sharedMemberProfileSchema } from "#profile-dates/contracts";
import { memberPhoto, membership, user } from "#platform/api/schema";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let owner: string;
let member: string;
let other: string;
let outsider: string;
let communityId: string;
let otherCommunityId: string;
let memberId: string;
let otherId: string;
let ownerId: string;

async function createCommunity(name: string, cookie: string) {
  const response = await app.request("/api/communities", {
    cookie, headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Share faces", guidelines: "Be kind.", theme: "grove", displayName: "Owner of " + name },
  });
  return communitySchema.parse(await response.json()).id;
}

function addMember(email: string, displayName: string, id: string, community = communityId) {
  const account = app.db.select().from(user).where(eq(user.email, email)).get();
  if (!account) throw new Error("Missing account " + email);
  app.db.insert(membership).values({ id, communityId: community, accountId: account.id, displayName, role: "member", createdAt: new Date() }).run();
}

beforeAll(async () => {
  app = await openTestApp();
  const emails = ["pp-owner", "pp-member", "pp-other", "pp-outsider"].map((name) => name + "@example.test");
  for (const email of emails) await app.register(email);
  owner = await app.signIn(emails[0] ?? "");
  member = await app.signIn(emails[1] ?? "");
  other = await app.signIn(emails[2] ?? "");
  outsider = await app.signIn(emails[3] ?? "");
  communityId = await createCommunity("Faces", owner);
  otherCommunityId = await createCommunity("Other faces", outsider);
  memberId = randomUUID();
  otherId = randomUUID();
  addMember(emails[1] ?? "", "Member", memberId);
  addMember(emails[2] ?? "", "Other", otherId);
  const found = app.db.select({ id: membership.id }).from(membership).where(eq(membership.communityId, communityId)).all().find(({ id }) => id !== memberId && id !== otherId);
  ownerId = found?.id ?? "";
});
afterAll(async () => app?.close());

const files = (id = communityId) => {
  const directory = join(app.directory, "profile-photos", id);
  return existsSync(directory) ? readdirSync(directory) : [];
};
const red = { r: 200, g: 40, b: 40 };
const blue = { r: 20, g: 40, b: 220 };
const solid = (width: number, height: number, background = red) => sharp({ create: { width, height, channels: 3, background } });
const jpeg = (width = 400, height = 300, orientation?: number) => {
  const image = solid(width, height).jpeg();
  return (orientation ? image.withExif({ IFD0: { Copyright: "Secret camera" } }).withMetadata({ orientation }) : image).toBuffer();
};
// Red on the left half, blue on the right.
async function halves(width = 200, height = 100) {
  const right = await solid(width / 2, height, blue).png().toBuffer();
  return solid(width, height).composite([{ input: right, left: width / 2, top: 0 }]).png().toBuffer();
}
const bytes = (data: Buffer) => new Uint8Array(data);
const query = (crop = { x: 0, y: 0, size: 1 }) => `?x=${crop.x}&y=${crop.y}&size=${crop.size}`;
const photoPath = (id = communityId) => `/api/communities/${id}/members/me/photo`;

function put(data: Uint8Array<ArrayBuffer>, options: { cookie?: string; key?: string; crop?: { x: number; y: number; size: number }; id?: string; search?: string } = {}) {
  return app.request(photoPath(options.id) + (options.search ?? query(options.crop)), {
    method: "PUT", cookie: options.cookie ?? member, body: data, headers: { "idempotency-key": options.key ?? randomUUID(), "content-type": "application/octet-stream" },
  });
}
async function save(data: Buffer, options: Parameters<typeof put>[1] = {}) {
  const response = await put(bytes(data), options);
  expect(response.status).toBe(200);
  return profilePhotoSchema.parse(await response.json());
}
const code = async (response: Response) => z.looseObject({ code: z.string().optional() }).parse(await response.json()).code;
const rowOf = (id: string) => app.db.select().from(memberPhoto).where(eq(memberPhoto.membershipId, id)).get();
const storedFile = (id: string, community = communityId) => {
  const row = rowOf(id);
  if (!row) throw new Error("Missing photo row");
  return readFileSync(join(app.directory, "profile-photos", community, row.storageKey + ".webp"));
};
const view = (id: string, cookie: string, community = communityId) => app.request(`/api/communities/${community}/members/${id}/photo`, { cookie });
async function clear(id: string, cookie: string) {
  expect((await app.request(photoPath(), { method: "DELETE", cookie })).status).toBe(204);
  expect(rowOf(id)).toBeUndefined();
}

it("stores a 320 px square WebP without metadata and returns its version", async () => {
  const photo = await save(await jpeg(400, 300, 3));
  const row = rowOf(memberId);
  expect(row).toMatchObject({ communityId });
  expect(photo.photoVersion).toMatch(/^[0-9a-f]{16}$/);
  const stored = storedFile(memberId);
  const meta = await sharp(stored).metadata();
  expect(meta).toMatchObject({ format: "webp", width: 320, height: 320 });
  expect(meta.exif).toBeUndefined();
  expect(stored.includes(Buffer.from("Secret camera"))).toBe(false);
  expect(files()).toHaveLength(1);
  await clear(memberId, member);
});

it("refuses the wrong type, garbage, an empty body, and a missing or bad crop", async () => {
  const gif = await solid(20, 20).gif().toBuffer();
  const tiff = await solid(20, 20).tiff().toBuffer();
  for (const data of [gif, tiff, Buffer.from("not an image"), Buffer.from("%PDF-1.4 hello")]) {
    const response = await put(bytes(data));
    expect(response.status).toBe(400);
    expect(await code(response)).toBe("INVALID_PROFILE_PHOTO");
  }
  expect((await put(new Uint8Array(), {})).status).toBe(400);
  const good = bytes(await jpeg());
  for (const search of ["", "?x=0&y=0", "?x=a&y=0&size=1", "?x=0&y=0&size=0", "?x=0&y=2&size=1"]) {
    const response = await put(good, { search });
    expect(response.status).toBe(400);
    expect(await code(response)).toBe("INVALID_PROFILE_PHOTO");
  }
  expect(rowOf(memberId)).toBeUndefined();
  expect(files()).toHaveLength(0);
});

it("refuses a photo over 8 MB", async () => {
  const response = await put(new Uint8Array(8 * 1024 * 1024 + 1));
  expect(response.status).toBe(413);
  expect(await code(response)).toBe("PROFILE_PHOTO_TOO_LARGE");
  expect(rowOf(memberId)).toBeUndefined();
});

it("keeps the chosen square", async () => {
  await save(await halves(), { crop: { x: 0.5, y: 0, size: 1 } });
  const { data, info } = await sharp(storedFile(memberId)).raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => ({ r: data[(y * info.width + x) * info.channels], b: data[(y * info.width + x) * info.channels + 2] });
  expect(at(160, 160).b).toBeGreaterThan(150);
  expect(at(160, 160).r).toBeLessThan(80);
  await save(await halves(), { crop: { x: 0, y: 0, size: 0.5 } });
  const left = await sharp(storedFile(memberId)).raw().toBuffer({ resolveWithObject: true });
  expect(left.data[(160 * left.info.width + 160) * left.info.channels]).toBeGreaterThan(150);
  await clear(memberId, member);
});

it("measures the crop on the upright image and refuses a square that does not fit", async () => {
  // Stored sideways (100 x 50 with orientation 6): upright it is 50 x 100, so only y can move the square.
  const turned = await jpeg(100, 50, 6);
  await save(turned, { crop: { x: 0, y: 0.5, size: 1 } });
  expect(await sharp(storedFile(memberId)).metadata()).toMatchObject({ width: 320, height: 320 });
  const before = rowOf(memberId)?.storageKey;
  for (const crop of [{ x: 0.5, y: 0, size: 1 }, { x: 0, y: 0.9, size: 1 }, { x: 0.9, y: 0, size: 0.5 }]) {
    const response = await put(bytes(turned), { crop });
    expect(response.status).toBe(400);
    expect(await code(response)).toBe("INVALID_PROFILE_PHOTO");
  }
  expect(rowOf(memberId)?.storageKey).toBe(before);
  expect(files()).toHaveLength(1);
  await clear(memberId, member);
});

it("returns the stored photo for a retry with the same key, and conflicts on the same key with another image", async () => {
  const key = randomUUID();
  const image = await jpeg(300, 300);
  const first = await save(image, { key });
  const before = rowOf(memberId);
  expect(await save(image, { key })).toEqual(first);
  expect(rowOf(memberId)).toEqual(before);
  expect(files()).toHaveLength(1);
  const conflict = await put(bytes(await halves(100, 100)), { key });
  expect(conflict.status).toBe(409);
  expect(await code(conflict)).toBe("CREATE_OPERATION_CONFLICT");
  // The same image with another crop is another upload.
  const differentCrop = await put(bytes(image), { key, crop: { x: 0, y: 0, size: 0.5 } });
  expect(differentCrop.status).toBe(409);
  expect(rowOf(memberId)).toEqual(before);
  expect(files()).toHaveLength(1);
  await clear(memberId, member);
});

it("needs a client key", async () => {
  const response = await app.request(photoPath() + query(), { method: "PUT", cookie: member, body: bytes(await jpeg()), headers: { "content-type": "image/jpeg" } });
  expect(response.status).toBe(400);
});

it("removes the old file when a photo is replaced", async () => {
  const first = await save(await jpeg());
  const old = files();
  expect(old).toHaveLength(1);
  const second = await save(await halves());
  expect(second.photoVersion).not.toBe(first.photoVersion);
  expect(files()).toHaveLength(1);
  expect(files()).not.toEqual(old);
});

it("changes only the caller's own membership", async () => {
  await save(await jpeg(), { cookie: other });
  const untouched = rowOf(otherId);
  expect(untouched).toBeDefined();
  const otherFile = storedFile(otherId);
  expect(files()).toHaveLength(2);
  await clear(memberId, member);
  expect(rowOf(otherId)).toEqual(untouched);
  expect(storedFile(otherId).equals(otherFile)).toBe(true);
  expect(files()).toHaveLength(1);
  await save(await halves(), { cookie: member });
  expect(rowOf(otherId)).toEqual(untouched);
});

it("removes a photo and removing again also succeeds", async () => {
  await save(await jpeg(), { cookie: member });
  expect(files()).toHaveLength(2);
  await clear(memberId, member);
  expect(files()).toHaveLength(1);
  expect((await app.request(photoPath(), { method: "DELETE", cookie: member })).status).toBe(204);
  expect(files()).toHaveLength(1);
});

it("serves a photo to active members of the community, privately", async () => {
  await save(await jpeg(), { cookie: member });
  for (const cookie of [owner, other, member]) {
    const response = await view(memberId, cookie);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(response.headers.get("cache-control")).toBe("private, max-age=300");
    expect(await sharp(Buffer.from(await response.arrayBuffer())).metadata()).toMatchObject({ format: "webp", width: 320, height: 320 });
  }
});

it("answers every refusal with the same not-found", async () => {
  const missing = await view(ownerId, member);
  expect(missing.status).toBe(404);
  const expected: unknown = await missing.json();
  expect(expected).toEqual({ code: "PROFILE_PHOTO_NOT_FOUND" });
  const expectNotFound = async (response: Response) => {
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual(expected);
  };
  await expectNotFound(await view(memberId, outsider));
  await expectNotFound(await view(memberId, member, otherCommunityId));
  await expectNotFound(await view("not-a-uuid", member));
  await expectNotFound(await view(randomUUID(), member));
  await expectNotFound(await view(memberId, member, "not-a-uuid"));
  expect((await view(memberId, other)).status).toBe(200);

  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, otherId)).run();
  await expectNotFound(await view(memberId, other));
  app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, otherId)).run();
  await expectNotFound(await view(memberId, other));
  app.db.update(membership).set({ status: "active" }).where(eq(membership.id, otherId)).run();
  expect((await view(memberId, other)).status).toBe(200);

  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, memberId)).run();
  await expectNotFound(await view(memberId, owner));
  app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, memberId)).run();
  await expectNotFound(await view(memberId, owner));
  app.db.update(membership).set({ status: "active" }).where(eq(membership.id, memberId)).run();
  expect((await view(memberId, owner)).status).toBe(200);
});

it("lets only an active member change their photo", async () => {
  const image = bytes(await jpeg());
  expect((await put(image, { cookie: outsider })).status).toBe(404);
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, otherId)).run();
  expect((await put(image, { cookie: other })).status).toBe(404);
  expect((await app.request(photoPath(), { method: "DELETE", cookie: other })).status).toBe(404);
  expect(rowOf(otherId)).toBeDefined();
  app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, otherId)).run();
  expect((await put(image, { cookie: other })).status).toBe(404);
  app.db.update(membership).set({ status: "active" }).where(eq(membership.id, otherId)).run();
  expect((await app.request(photoPath(otherCommunityId), { method: "DELETE", cookie: other })).status).toBe(404);
});

it("shows the photo version in the directory, both profiles, and Chat authors", async () => {
  const version = (await save(await jpeg(), { cookie: member })).photoVersion;
  const directory = memberDirectorySchema.parse(await (await app.request(`/api/communities/${communityId}/members`, { cookie: owner })).json());
  expect(directory.members.find(({ membershipId }) => membershipId === memberId)?.photoVersion).toBe(version);
  expect(directory.members.find(({ membershipId }) => membershipId === ownerId)?.photoVersion).toBeNull();
  const shared = sharedMemberProfileSchema.parse(await (await app.request(`/api/communities/${communityId}/members/${memberId}/profile`, { cookie: owner })).json());
  expect(shared.photoVersion).toBe(version);
  const sharedNone = sharedMemberProfileSchema.parse(await (await app.request(`/api/communities/${communityId}/members/${ownerId}/profile`, { cookie: member })).json());
  expect(sharedNone.photoVersion).toBeNull();
  const self = selfProfileDatesSchema.parse(await (await app.request(`/api/communities/${communityId}/profile-dates/me`, { cookie: member })).json());
  expect(self.photoVersion).toBe(version);
  const ownerSelf = selfProfileDatesSchema.parse(await (await app.request(`/api/communities/${communityId}/profile-dates/me`, { cookie: owner })).json());
  expect(ownerSelf.photoVersion).toBeNull();

  expect((await app.request(`/api/communities/${communityId}/chat/community/messages`, { cookie: member, headers: { "idempotency-key": randomUUID() }, json: { body: "Hello" } })).status).toBe(201);
  expect((await app.request(`/api/communities/${communityId}/chat/community/messages`, { cookie: owner, headers: { "idempotency-key": randomUUID() }, json: { body: "Hi" } })).status).toBe(201);
  const page = chatPageSchema.parse(await (await app.request(`/api/communities/${communityId}/chat/community/messages`, { cookie: owner })).json());
  expect(page.items.find(({ body }) => body === "Hello")?.author).toMatchObject({ id: memberId, photoVersion: version });
  expect(page.items.find(({ body }) => body === "Hi")?.author).toMatchObject({ id: ownerId, photoVersion: null });
  await clear(memberId, member);
  const after = memberDirectorySchema.parse(await (await app.request(`/api/communities/${communityId}/members`, { cookie: owner })).json());
  expect(after.members.find(({ membershipId }) => membershipId === memberId)?.photoVersion).toBeNull();
});
