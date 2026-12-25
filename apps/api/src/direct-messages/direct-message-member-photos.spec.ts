import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it } from "vitest";
import { profilePhotoSchema } from "../../../../libs/contracts/src/profile-photo.js";
import { directConversationListSchema } from "#direct-messages/contracts";
import { openDirectFixture } from "../testing/direct-messages.js";
import type { DirectFixture, DirectName } from "../testing/direct-messages.js";

let f: DirectFixture;

beforeAll(async () => { f = await openDirectFixture("dm-photos"); });
afterAll(async () => f?.close());

const image = async (red: number) => new Uint8Array(await sharp({ create: { width: 400, height: 300, channels: 3, background: { r: red, g: 40, b: 40 } } }).jpeg().toBuffer());
const photoPath = (id: string) => `/api/communities/${id}/members/me/photo`;

async function savePhoto(name: DirectName, red: number, id = f.communityId) {
  const response = await f.app.request(photoPath(id) + "?x=0&y=0&size=1", {
    method: "PUT", cookie: f.cookies[name], body: await image(red),
    headers: { "content-type": "application/octet-stream", "idempotency-key": randomUUID() },
  });
  expect(response.status).toBe(200);
  return profilePhotoSchema.parse(await response.json()).photoVersion;
}

async function removePhoto(name: DirectName) {
  expect((await f.app.request(photoPath(f.communityId), { method: "DELETE", cookie: f.cookies[name] })).status).toBeLessThan(300);
}

/** What Alice is told about the other member, by the header, the list, and reopening, which must agree. */
async function otherMember(conversationId: string, memberId: string, id = f.communityId) {
  const header = (await f.header("alice", conversationId, id)).otherMember;
  const list = await f.app.request(f.base(id), { cookie: f.cookies.alice });
  const row = directConversationListSchema.parse(await list.json()).items.find((item) => item.id === conversationId);
  expect(row?.otherMember).toEqual(header);
  const reopened = await f.open("alice", memberId, id);
  if (reopened.ok) expect((await f.conversation(reopened)).otherMember).toEqual(header);
  return header;
}

it("reports the other member's photo version in this community through a change and a removal", async () => {
  const bob = f.member("bob");
  const conversationId = await f.between("alice", "bob");
  await f.message(await f.send("alice", conversationId, "Hello Bob"));
  expect(await otherMember(conversationId, bob.id)).toEqual({ membershipId: bob.id, displayName: "Bob", photoVersion: null });

  const first = await savePhoto("bob", 200);
  expect((await otherMember(conversationId, bob.id)).photoVersion).toBe(first);
  const second = await savePhoto("bob", 100);
  expect(second).not.toBe(first);
  expect((await otherMember(conversationId, bob.id)).photoVersion).toBe(second);

  await removePhoto("bob");
  expect((await otherMember(conversationId, bob.id)).photoVersion).toBeNull();
});

it("gives a suspended or departed member no photo version, as it gives no name", async () => {
  const carol = f.member("carol");
  const conversationId = await f.between("alice", "carol");
  await f.message(await f.send("alice", conversationId, "Hello Carol"));
  const version = await savePhoto("carol", 150);
  for (const status of ["suspended", "revoked"] as const) {
    f.setStatus("carol", status);
    expect(await otherMember(conversationId, carol.id)).toEqual({ membershipId: carol.id, displayName: null, photoVersion: null });
  }
  f.setStatus("carol", "active");
  expect((await otherMember(conversationId, carol.id)).photoVersion).toBe(version);
});

it("keeps each community's photo to its own conversation between the same two people", async () => {
  const here = await f.between("alice", "bob");
  const elsewhere = await f.between("alice", "bob", f.otherCommunityId);
  await f.message(await f.send("alice", here, "Here"));
  await f.message(await f.send("alice", elsewhere, "Elsewhere", {}, randomUUID(), f.otherCommunityId));
  const mine = f.member("bob").id;
  const theirs = f.member("bob", f.otherCommunityId).id;

  const local = await savePhoto("bob", 220);
  expect((await otherMember(here, mine)).photoVersion).toBe(local);
  expect((await otherMember(elsewhere, theirs, f.otherCommunityId)).photoVersion).toBeNull();

  const other = await savePhoto("bob", 60, f.otherCommunityId);
  expect((await otherMember(here, mine)).photoVersion).toBe(local);
  expect((await otherMember(elsewhere, theirs, f.otherCommunityId)).photoVersion).toBe(other);
});

it("never stands a private account photo in for a community photo", async () => {
  const dave = f.member("dave");
  const conversationId = await f.between("alice", "dave");
  await f.message(await f.send("alice", conversationId, "Hello Dave"));
  const uploaded = await f.app.request("/api/account/photo?x=0&y=0&size=1&preference=community&expectedRevision=0", {
    method: "PUT", cookie: f.cookies.dave, body: await image(90),
    headers: { "content-type": "image/jpeg", "idempotency-key": randomUUID() },
  });
  expect(uploaded.status).toBe(200);
  expect(await otherMember(conversationId, dave.id)).toEqual({ membershipId: dave.id, displayName: "Dave", photoVersion: null });
});
