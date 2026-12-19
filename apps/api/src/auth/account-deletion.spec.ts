import { randomUUID } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { chatPageSchema } from "#contracts/chat";
import { directConversationSchema, directMessagePageSchema } from "#direct-messages/contracts";
import { memberPhoto, memberReminder, membership, user } from "#platform/api/schema";
import { notificationPreference, pushDevice, pushJob, session } from "../db/schema.js";
import { addMember, createCommunity, createPerson } from "../testing/community-world.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
const url = "/api/auth/delete-my-account";
const password = "long-test-password";

beforeAll(async () => { app = await openTestApp(); });
afterAll(async () => app?.close());

it("requires the account's password and blocks the only active owner", async () => {
  const owner = await createPerson(app, "deletion-owner@example.test");
  const another = await createPerson(app, "deletion-other@example.test");
  const community = await createCommunity(app, owner, "Owner block");
  const otherMember = addMember(app, community, another, "Other member");
  app.db.update(membership).set({ role: "owner", status: "suspended" }).where(eq(membership.id, otherMember)).run();
  const request = (value: string) => app.request(url, { cookie: owner.cookie, json: { password: value } });

  expect(await (await app.request(url, { cookie: owner.cookie })).json())
    .toEqual({ password: true, passkey: false, blocked: true });
  expect((await request("wrong-password")).status).toBe(401);
  const blocked = await request(password);
  expect(blocked.status).toBe(409);
  expect(await blocked.json()).toMatchObject({ code: "LAST_COMMUNITY_OWNER" });
  expect((await app.request("/api/session", { cookie: owner.cookie })).status).toBe(200);
});

it("deletes only the signed-in account across communities and reapplies deletion to a restored backup", async () => {
  const email = "deletion-member@example.test";
  const person = await createPerson(app, email);
  const secondCookie = await app.signIn(email);
  const owner = await createPerson(app, "deletion-community-owner@example.test");
  const first = await createCommunity(app, owner, "First deletion community");
  const second = await createCommunity(app, owner, "Second deletion community");
  const firstMember = addMember(app, first, person, "First identity");
  const secondMember = addMember(app, second, person, "Second identity");
  const memberships = [firstMember, secondMember];
  const peer = await createPerson(app, "deletion-survivor@example.test");
  const recipient = addMember(app, first, peer, "Recipient");
  const survivor = addMember(app, second, peer, "Survivor");
  for (const membershipId of [...memberships, survivor]) {
    app.db.insert(notificationPreference).values({ membershipId, muted: true }).run();
  }
  for (const row of app.db.select().from(session).where(eq(session.userId, person.accountId)).all()) {
    app.db.insert(pushDevice).values({
      id: randomUUID(), accountId: person.accountId, sessionId: row.id,
      endpoint: "https://push.example.test/" + row.id, p256dh: "fixture", auth: "fixture",
    }).run();
  }
  const peerSession = app.db.select({ id: session.id }).from(session).where(eq(session.userId, peer.accountId)).get();
  if (!peerSession) throw new Error("Expected the recipient session");
  const peerDevice = randomUUID();
  app.db.insert(pushDevice).values({ id: peerDevice, accountId: peer.accountId, sessionId: peerSession.id,
    endpoint: "https://push.example.test/peer", p256dh: "fixture", auth: "fixture" }).run();
  const job = randomUUID();
  const future = new Date(Date.now() + 86_400_000);
  app.db.insert(pushJob).values({ id: job, category: "community-chat", messageId: randomUUID(), communityId: first,
    recipientId: recipient, actorId: firstMember, deviceId: peerDevice, availableAt: future, expiresAt: future }).run();
  app.db.insert(memberReminder).values({ id: randomUUID(), kind: "profile-photo", communityId: second, membershipId: secondMember, pending: true }).run();
  const storageKey = randomUUID();
  const photoDirectory = join(app.directory, "profile-photos", first);
  const photoPath = join(photoDirectory, storageKey + ".webp");
  mkdirSync(photoDirectory, { recursive: true });
  writeFileSync(photoPath, "synthetic image file");
  app.db.insert(memberPhoto).values({ communityId: first, membershipId: firstMember, storageKey, operationKey: randomUUID(),
    fingerprint: "fixture", updatedAt: new Date() }).run();

  const published = (path: string, json: object) => app.request(path, { cookie: person.cookie, json, headers: { "idempotency-key": randomUUID() } });
  const root = "/api/communities/" + first;
  expect((await published(root + "/chat/community/messages", { body: "Shared history" })).status).toBe(201);
  const opened = await published(root + "/direct-messages", { memberId: recipient });
  expect(opened.status).toBe(200);
  const conversation = root + "/direct-messages/" + directConversationSchema.parse(await opened.json()).id;
  expect((await published(conversation + "/messages", { body: "Recipient keeps this" })).status).toBe(201);

  const backup = join(app.directory, "before.sqlite");
  await app.db.$client.backup(backup);

  function verifyDeletion() {
    expect(app.db.select().from(user).where(eq(user.id, person.accountId)).get()).toBeUndefined();
    expect(app.db.select().from(session).where(eq(session.userId, person.accountId)).all()).toEqual([]);
    expect(app.db.select().from(pushDevice).where(eq(pushDevice.accountId, person.accountId)).all()).toEqual([]);
    expect(app.db.select().from(pushDevice).where(eq(pushDevice.id, peerDevice)).get()).toBeDefined();
    expect(app.db.select().from(pushJob).where(eq(pushJob.id, job)).get()).toBeUndefined();
    expect(app.db.select().from(memberReminder).where(eq(memberReminder.membershipId, secondMember)).get()).toBeUndefined();
    expect(existsSync(photoPath)).toBe(false);
    for (const id of memberships) {
      expect(app.db.select().from(membership).where(eq(membership.id, id)).get())
        .toMatchObject({ accountId: null, displayName: "Deleted member", status: "revoked" });
      expect(app.db.select().from(notificationPreference).where(eq(notificationPreference.membershipId, id)).get()).toBeUndefined();
    }
    expect(app.db.select().from(notificationPreference).where(eq(notificationPreference.membershipId, survivor)).get()?.muted).toBe(true);
  }

  expect((await app.request(url, { cookie: person.cookie, json: { password, accountId: owner.accountId } })).status).toBe(400);
  expect((await app.request(url, { cookie: person.cookie, json: { password } })).status).toBe(200);
  verifyDeletion();
  const shared = chatPageSchema.parse(await (await app.request(root + "/chat/community/messages", { cookie: peer.cookie })).json());
  expect(shared.items).toContainEqual(expect.objectContaining({
    body: "Shared history", author: { id: firstMember, displayName: "Deleted member", deleted: true },
  }));
  const direct = directConversationSchema.parse(await (await app.request(conversation, { cookie: peer.cookie })).json());
  expect(direct).toMatchObject({ otherMember: { displayName: "Deleted member", deleted: true }, canSend: false });
  const directPage = directMessagePageSchema.parse(await (await app.request(conversation + "/messages", { cookie: peer.cookie })).json());
  expect(directPage.items).toMatchObject([{ body: "Recipient keeps this", isOwn: false }]);
  for (const cookie of [person.cookie, secondCookie]) {
    expect((await app.request("/api/session", { cookie })).status).toBe(401);
  }

  await app.restart(() => {
    copyFileSync(backup, join(app.directory, "test.sqlite"));
    writeFileSync(photoPath, "restored synthetic image");
  });
  verifyDeletion();
  expect((await app.request("/api/session", { cookie: secondCookie })).status).toBe(401);
  expect((await app.request("/api/session", { cookie: owner.cookie })).status).toBe(200);
});
