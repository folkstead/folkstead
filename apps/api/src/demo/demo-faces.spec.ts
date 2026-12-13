import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it } from "vitest";
import { memberPhoto, membership, user } from "#platform/api/schema";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";
import { demoFaces, demoFacesDirectory, seedDemoFaces } from "./demo-faces.js";

let app: TestApp;
let scratch: string;
beforeAll(async () => {
  app = await openTestApp({ demo: true });
  scratch = await mkdtemp(join(tmpdir(), "folkstead-faces-"));
});
afterAll(async () => {
  await app?.close();
  await rm(scratch, { recursive: true, force: true });
});

const keepInitials = ["Val M", "Leeanne K", "Kamila P", "Cheryl A", "Sue G"];
const databasePath = () => join(app.directory, "test.sqlite");
const accounts = () => new Map(app.db.select({ id: user.id, name: user.name }).from(user).all().map(({ id, name }) => [name, id]));
const photographed = () => app.db.select({ name: membership.displayName, communityId: membership.communityId }).from(memberPhoto)
  .innerJoin(membership, eq(membership.id, memberPhoto.membershipId)).all();

async function seed(path: string) {
  const response = await app.request(path, { method: "POST" });
  expect(response.status).toBe(200);
}

it("lists faces for exactly the 20 people and none of the five who keep their initials", () => {
  expect(Object.keys(demoFaces)).toHaveLength(20);
  for (const name of keepInitials) expect(demoFaces).not.toHaveProperty(name);
  expect(new Set(Object.values(demoFaces)).size).toBe(20);
});

it("bundles one clean 320 px WebP for each listed person and no other image", async () => {
  const entries = await readdir(demoFacesDirectory);
  expect(entries.filter((file) => file.endsWith(".webp")).sort()).toEqual(Object.values(demoFaces).sort());
  expect(entries.filter((file) => /\.(webp|png|jpe?g|gif|avif|tiff?|svg|heic)$/i.test(file) && !file.endsWith(".webp"))).toEqual([]);
  for (const file of Object.values(demoFaces)) {
    const meta = await sharp(await readFile(join(demoFacesDirectory, file))).metadata();
    expect(meta, file).toMatchObject({ format: "webp", width: 320, height: 320 });
    expect(meta.exif, file).toBeUndefined();
    expect(meta.icc, file).toBeUndefined();
    expect(meta.xmp, file).toBeUndefined();
  }
});

it("seeds with initials when no face files exist", { timeout: 60_000 }, async () => {
  await seed("/api/dev/demo/seed");
  expect(accounts().size).toBeGreaterThanOrEqual(25);
  // The seed stores the bundled faces; clear them to see what an empty folder leaves.
  app.db.delete(memberPhoto).run();
  await rm(join(app.directory, "profile-photos"), { recursive: true, force: true });
  const empty = await mkdtemp(join(scratch, "empty-"));
  await seedDemoFaces(app.db, databasePath(), accounts(), empty);
  expect(photographed()).toHaveLength(0);
});

it("seeds the bundled faces for listed people and leaves a sign-in persona without one", async () => {
  await seed("/api/dev/demo/reset");
  const names = new Set(photographed().map(({ name }) => name));
  expect(names.has("Mary B")).toBe(true);
  expect(names.has("Val M")).toBe(false);
  const val = app.db.select({ id: membership.id }).from(membership).where(eq(membership.displayName, "Val M")).all();
  expect(val.length).toBeGreaterThan(0);
}, 60_000);

it("gives the 20 listed people a photo in every community they belong to and leaves the five", async () => {
  const directory = await mkdtemp(join(scratch, "faces-"));
  const wide = await sharp({ create: { width: 500, height: 300, channels: 3, background: { r: 120, g: 90, b: 60 } } }).jpeg().toBuffer();
  const tall = await sharp({ create: { width: 200, height: 400, channels: 3, background: { r: 60, g: 90, b: 120 } } }).png().toBuffer();
  let index = 0;
  for (const file of Object.values(demoFaces)) await writeFile(join(directory, file), index++ % 2 ? tall : wide);
  await seedDemoFaces(app.db, databasePath(), accounts(), directory);

  const all = app.db.select({ name: membership.displayName, communityId: membership.communityId, id: membership.id }).from(membership).all();
  const photos = new Set(app.db.select({ id: memberPhoto.membershipId }).from(memberPhoto).all().map(({ id }) => id));
  for (const { name, id } of all) {
    expect(photos.has(id), name).toBe(name in demoFaces);
  }
  expect(all.filter(({ name }) => keepInitials.includes(name)).length).toBeGreaterThan(0);
  expect(photographed().filter(({ name }) => name === "Mary B").length).toBeGreaterThan(1);
  const row = app.db.select().from(memberPhoto).get();
  if (!row) throw new Error("Missing photo row");
  const stored = join(app.directory, "profile-photos", row.communityId, row.storageKey + ".webp");
  expect(await sharp(await readFile(stored)).metadata()).toMatchObject({ format: "webp", width: 320, height: 320 });
});

it("replaces the profile photos with a demo reset", async () => {
  const before = new Set(app.db.select({ key: memberPhoto.storageKey }).from(memberPhoto).all().map(({ key }) => key));
  expect(before.size).toBeGreaterThan(0);
  await seed("/api/dev/demo/reset");
  const after = app.db.select({ key: memberPhoto.storageKey, communityId: memberPhoto.communityId }).from(memberPhoto).all();
  expect(after.length).toBe(before.size);
  for (const { key } of after) expect(before.has(key)).toBe(false);
  const onDisk = (await readdir(join(app.directory, "profile-photos"), { recursive: true })).filter((file) => file.endsWith(".webp"));
  expect(onDisk).toHaveLength(after.length);
}, 60_000);
