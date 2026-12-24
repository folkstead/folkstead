import { randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it } from "vitest";
import { accountHeader } from "#contracts/account";
import { accountPhotoSchema } from "#members/contracts";
import { memberPhoto, user } from "#platform/api/schema";
import { addMember, createCommunity, createPerson } from "../testing/community-world.js";
import type { Person } from "../testing/community-world.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

const path = "/api/account/photo";
const none = { revision: 0, photoVersion: null, preference: "skip" };
let app: TestApp;
let owner: Person;
let member: Person;

beforeAll(async () => {
  app = await openTestApp({ staffEmails: ["photo-owner@example.test"] });
  owner = await createPerson(app, "photo-owner@example.test");
  member = await createPerson(app, "photo-member@example.test");
});
afterAll(async () => app?.close());

const image = (red = 200) => sharp({ create: { width: 400, height: 300, channels: 3, background: { r: red, g: 40, b: 40 } } })
  .jpeg().withExif({ IFD0: { Copyright: "Secret camera" } }).toBuffer();
const files = () => {
  const directory = join(app.directory, "account-photos");
  return existsSync(directory) ? readdirSync(directory) : [];
};
const state = async (person: Person) => accountPhotoSchema.parse(await (await app.request(path, { cookie: person.cookie })).json());

async function upload(person: Person, revision: number, data: Buffer, key: string = randomUUID(), preference = "skip") {
  return app.request(path + "?x=0&y=0&size=1&preference=" + preference + "&expectedRevision=" + revision, {
    cookie: person.cookie, method: "PUT", body: new Uint8Array(data),
    headers: { "content-type": "image/jpeg", "idempotency-key": key },
  });
}
const read = (person: Person, version: string | null) => app.request(path + "/image?v=" + version, { cookie: person.cookie });
const remove = (person: Person, revision: number) => app.request(path + "?expectedRevision=" + revision, { cookie: person.cookie, method: "DELETE" });
const prefer = (person: Person, revision: number, preference: string) =>
  app.request(path, { cookie: person.cookie, method: "PATCH", json: { expectedRevision: revision, preference } });

it("requires the session account for every read and write", async () => {
  for (const [method, url] of [["GET", path], ["GET", path + "/image?v=0000000000000000"], ["PUT", path], ["PATCH", path], ["DELETE", path]] as const) {
    expect((await app.request(url, { method })).status, method + url).toBe(401);
  }
  const stale = await app.request(path, { cookie: owner.cookie, headers: { [accountHeader]: member.accountId } });
  expect(stale.status).toBe(409);
  expect(await state(owner)).toEqual(none);
});

it("stores a cropped copy without metadata that only its account can read, and no membership photo changes", async () => {
  const communityId = await createCommunity(app, owner, "Private photos");
  addMember(app, communityId, member, "Local name");
  const saved = accountPhotoSchema.parse(await (await upload(member, 0, await image())).json());
  expect(saved).toMatchObject({ revision: 1, preference: "skip" });
  const response = await read(member, saved.photoVersion);
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/webp");
  expect(response.headers.get("cache-control")).toBe("no-store");
  const metadata = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
  expect(metadata).toMatchObject({ width: 320, height: 320, format: "webp" });
  expect(metadata.exif).toBeUndefined();

  // The community owner, who is also platform staff, gets nothing, even with the exact version.
  expect((await read(owner, saved.photoVersion)).status).toBe(404);
  expect((await app.request(path + "/image?v=" + saved.photoVersion + "&accountId=" + member.accountId, { cookie: owner.cookie })).status).toBe(404);
  expect(await state(owner)).toEqual(none);
  expect(app.db.select().from(memberPhoto).all()).toEqual([]);
  const directory = await (await app.request("/api/communities/" + communityId + "/members", { cookie: owner.cookie })).text();
  expect(directory).not.toContain(String(saved.photoVersion));
});

it("replaces, keeps a preference change, rejects a stale device, and removes the files it leaves behind", async () => {
  const person = await createPerson(app, "photo-devices@example.test");
  const before = files().length;
  const key = randomUUID();
  const data = await image();
  const first = accountPhotoSchema.parse(await (await upload(person, 0, data, key)).json());
  // A retry of the same request answers as the first did.
  expect(await (await upload(person, 0, data, key)).json()).toEqual(first);
  expect((await upload(person, 0, await image(10), key)).status).toBe(409);
  // The revision is part of the request: the same key cannot be reused for a later one.
  expect((await upload(person, 1, data, key)).status).toBe(409);
  const preferred = accountPhotoSchema.parse(await (await prefer(person, 1, "community")).json());
  expect(preferred).toEqual({ revision: 2, photoVersion: first.photoVersion, preference: "community" });

  const results = await Promise.all([upload(person, 2, await image(60)), upload(person, 2, await image(90))]);
  expect(results.map((response) => response.status).sort()).toEqual([200, 409]);
  const second = await state(person);
  expect(second.revision).toBe(3);
  expect(second.photoVersion).not.toBe(first.photoVersion);
  expect(files()).toHaveLength(before + 1);
  expect((await read(person, first.photoVersion)).status).toBe(404);

  for (const response of [await remove(person, 2), await prefer(person, 2, "skip")]) expect(response.status).toBe(409);
  expect(await (await remove(person, 3)).json()).toEqual({ revision: 4, photoVersion: null, preference: "skip" });
  expect(files()).toHaveLength(before);
  expect((await read(person, second.photoVersion)).status).toBe(404);
  // The revision survives removal, so a stale device cannot put a photo back.
  expect((await upload(person, 0, data)).status).toBe(409);
  expect((await prefer(person, 4, "community")).status).toBe(409);
});

it("answers concurrent retries of one upload alike and keeps one file", async () => {
  const person = await createPerson(app, "photo-retries@example.test");
  const before = files().length;
  const key = randomUUID();
  const data = await image();
  const results = await Promise.all([upload(person, 0, data, key), upload(person, 0, data, key)]);
  expect(results.map((response) => response.status)).toEqual([200, 200]);
  const [first, second] = await Promise.all(results.map(async (response) => accountPhotoSchema.parse(await response.json())));
  expect(second).toEqual(first);
  expect(first).toMatchObject({ revision: 1 });
  expect(files()).toHaveLength(before + 1);
});

it("leaves the previous photo and no file when an upload is refused", async () => {
  const person = await createPerson(app, "photo-fails@example.test");
  const saved = accountPhotoSchema.parse(await (await upload(person, 0, await image())).json());
  const before = files();
  expect((await upload(person, 1, Buffer.from("not a photo"))).status).toBe(400);
  expect((await upload(person, 1, Buffer.alloc(8 * 1024 * 1024 + 1))).status).toBe(413);
  expect((await upload(person, 1, await image(), randomUUID(), "private")).status).toBe(400);
  expect(files()).toEqual(before);
  expect(await state(person)).toEqual(saved);
});

it("sweeps the file of a deleted account and leaves the others", async () => {
  const sweep = () => app.accountPhotos().sweep(new Date(Date.now() + 2 * 60 * 60 * 1_000));
  await sweep();
  const kept = files();
  const deleted = await createPerson(app, "photo-deleted@example.test");
  const cascaded = await createPerson(app, "photo-cascaded@example.test");
  for (const person of [deleted, cascaded]) expect((await upload(person, 0, await image())).status).toBe(200);
  expect(files()).toHaveLength(kept.length + 2);
  app.db.transaction((tx) => app.memberLifecycle().accountDeleted(tx, deleted.accountId));
  app.db.delete(user).where(eq(user.id, cascaded.accountId)).run();
  // A file written moments ago may belong to an upload that has not saved its row yet.
  await app.accountPhotos().sweep();
  expect(files()).toHaveLength(kept.length + 2);
  await sweep();
  expect(files()).toEqual(kept);
});
