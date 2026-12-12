import { randomUUID } from "node:crypto";
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { openTestApp } from "../testing/test-app.js";
import { communityLogo, membership, user } from "#platform/api/schema";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let owner: string;
let member: string;
let outsider: string;
let community: string;
let slug: string;
let png: Uint8Array<ArrayBuffer>;
let files: string;

beforeAll(async () => {
  app = await openTestApp();
  for (const email of ["owner@example.test", "member@example.test", "outsider@example.test"]) await app.register(email);
  [owner, member, outsider] = await Promise.all([
    app.signIn("owner@example.test"), app.signIn("member@example.test"), app.signIn("outsider@example.test"),
  ]);
  const created = communitySchema.parse(await (await app.request("/api/communities", {
    cookie: owner, headers: { "idempotency-key": randomUUID() }, json: { name: "Logo host", purpose: "Show community logos", guidelines: "Share kindly.", displayName: "Owner", theme: "grove" },
  })).json());
  community = created.id;
  slug = created.slug;
  const account = app.db.select().from(user).where(eq(user.email, "member@example.test")).get();
  if (!account) throw new Error("Missing member fixture");
  app.db.insert(membership).values({
    id: randomUUID(), communityId: community, accountId: account.id, role: "member", displayName: "Member", createdAt: new Date(),
  }).run();
  files = join(app.directory, "logos");
  png = new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: "blue" } }).png().toBuffer());
});
afterAll(async () => app?.close());

function upload(body: Uint8Array<ArrayBuffer>, mime = "image/png", cookie = owner) {
  return app.request("/api/communities/" + community + "/logo", { method: "PUT", cookie, body, headers: { "content-type": mime } });
}
function read(cookie = member) {
  return app.request("/api/communities/" + community + "/logo", { cookie });
}

it("re-encodes a valid logo and restricts reads to members and writes to owners", async () => {
  expect((await upload(png, "image/png", outsider)).status).toBe(404);
  expect((await upload(png, "image/png", member)).status).toBe(404);
  expect((await upload(png)).status).toBe(204);
  expect((await read(outsider)).status).toBe(404);
  const image = await read();
  expect(image.status).toBe(200);
  expect(image.headers.get("content-type")).toBe("image/webp");
  const meta = await sharp(Buffer.from(await image.arrayBuffer())).metadata();
  expect(meta.format).toBe("webp");
  expect(meta.width).toBe(8);
  const summary = await app.request("/api/communities/" + slug, { cookie: member });
  expect(communitySchema.parse(await summary.json()).hasLogo).toBe(true);
});

it("rejects oversized, deceptive, unrecognized, and excessive-dimension uploads", async () => {
  expect((await upload(new Uint8Array(2 * 1024 * 1024 + 1))).status).toBe(413);
  expect((await upload(png, "image/jpeg")).status).toBe(400);
  expect((await upload(png, "image/svg+xml")).status).toBe(400);
  expect((await upload(new Uint8Array([1, 2, 3]))).status).toBe(400);
  const wide = new Uint8Array(await sharp({ create: { width: 2049, height: 1, channels: 3, background: "red" } }).png().toBuffer());
  expect((await upload(wide)).status).toBe(400);
});

it("removes replaced files and cleans a failed write without losing the current logo", async () => {
  expect((await upload(png)).status).toBe(204);
  const before = readdirSync(files);
  expect(before).toHaveLength(1);
  expect((await upload(png)).status).toBe(204);
  const after = readdirSync(files);
  expect(after).toHaveLength(1);
  expect(after).not.toEqual(before);
  app.db.run(sql`CREATE TRIGGER test_abort_logo BEFORE UPDATE ON community_logo
    BEGIN SELECT RAISE(ABORT, 'fixture failure'); END`);
  try {
    expect((await upload(png)).status).toBe(500);
    expect(readdirSync(files)).toEqual(after);
    expect((await read()).status).toBe(200);
  } finally {
    app.db.run(sql`DROP TRIGGER test_abort_logo`);
  }
});

it("accepts one replacement from competing logo drafts and cleans up the stale file", async () => {
  expect((await upload(png)).status).toBe(204);
  const summary = async () => communitySchema.parse(await (await app.request("/api/communities/" + slug, { cookie: owner })).json());
  const version = (await summary()).logoVersion;
  if (!version) throw new Error("Expected the saved logo version");
  const replace = (image: Uint8Array<ArrayBuffer>, expectedVersion = version) => app.request("/api/communities/" + community + "/logo", {
    method: "PUT", cookie: owner, body: image, headers: { "content-type": "image/png", "x-expected-logo-version": expectedVersion },
  });
  const other = new Uint8Array(await sharp({ create: { width: 12, height: 12, channels: 3, background: "red" } }).png().toBuffer());
  const staleAbsent = await replace(other, "none");
  const [first, second] = await Promise.all([replace(png), replace(other)]);
  expect([first.status, second.status].sort()).toEqual([204, 409]);
  expect(staleAbsent.status).toBe(409);
  const rejected = first.status === 409 ? first : second;
  expect(await rejected.json()).toHaveProperty("code", "COMMUNITY_LOGO_CONFLICT");
  expect(readdirSync(files)).toHaveLength(1);
  expect((await summary()).logoVersion).not.toBe(version);
  const image = await read();
  const metadata = await sharp(Buffer.from(await image.arrayBuffer())).metadata();
  expect(metadata.width).toBe(first.ok ? 8 : 12);
});

it("rejects unsafe storage keys and foreign-community reads", async () => {
  expect((await upload(png)).status).toBe(204);
  const record = app.db.select().from(communityLogo).where(eq(communityLogo.communityId, community)).get();
  if (!record) throw new Error("Missing current logo metadata");
  writeFileSync(join(app.directory, "private.webp"), "private data");
  app.db.update(communityLogo).set({ storageKey: "../private" }).where(eq(communityLogo.communityId, community)).run();
  try {
    expect((await read()).status).toBe(404);
  } finally {
    app.db.update(communityLogo).set({ storageKey: record.storageKey }).where(eq(communityLogo.communityId, community)).run();
  }
  expect((await read(outsider)).status).toBe(404);
});
