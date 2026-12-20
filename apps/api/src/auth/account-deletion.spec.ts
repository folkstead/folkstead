import { randomUUID } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import sharp from "sharp";
import { chatChangesSchema, chatMessageSchema, chatPageSchema, chatPhotoUploadSchema } from "#contracts/chat";
import { directConversationSchema, directMessagePageSchema, directMessageSchema } from "#direct-messages/contracts";
import { memberPhoto, memberReminder, membership, user } from "#platform/api/schema";
import { chatMessageReport, meetup, meetupPushEvent, notificationPreference, pushDevice, pushJob, session, staffAccessLog, staffCommunityChange } from "../db/schema.js";
import { createApp } from "../app.module.js";
import { addMember, createCommunity, createPerson } from "../testing/community-world.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";
import { deletionLedger } from "./deletion-ledger.js";

let app: TestApp;
const url = "/api/auth/delete-my-account";
const password = "long-test-password";
const staffEmail = "deletion-member@example.test";
const remainingStaffEmail = "deletion-survivor@example.test";

beforeAll(async () => { app = await openTestApp({ staffEmails: [staffEmail, remainingStaffEmail] }); });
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
  const email = staffEmail;
  const person = await createPerson(app, email);
  const secondCookie = await app.signIn(email);
  const owner = await createPerson(app, "deletion-community-owner@example.test");
  const first = await createCommunity(app, owner, "First deletion community", {
    "chat-photos": "on", "direct-message-photos": "on", "meetup-photos": "on",
  });
  const second = await createCommunity(app, owner, "Second deletion community");
  const firstMember = addMember(app, first, person, "First identity");
  const secondMember = addMember(app, second, person, "Second identity");
  const memberships = [firstMember, secondMember];
  const peer = await createPerson(app, remainingStaffEmail);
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

  const published = (path: string, json: object, cookie = person.cookie) => app.request(path, {
    cookie, json, headers: { "idempotency-key": randomUUID() },
  });
  const root = "/api/communities/" + first;
  const feed = root + "/chat/community";
  const sharedPost = chatMessageSchema.parse(await (await published(feed + "/messages", { body: "Shared history" })).json());
  const opened = await published(root + "/direct-messages", { memberId: recipient });
  expect(opened.status).toBe(200);
  const conversation = root + "/direct-messages/" + directConversationSchema.parse(await opened.json()).id;
  expect((await published(conversation + "/messages", { body: "Recipient keeps this" })).status).toBe(201);

  const meetupId = randomUUID();
  const replyEvent = randomUUID();
  const now = new Date();
  app.db.insert(meetup).values({ id: meetupId, communityId: first, organizerId: recipient, title: "Gallery meetup", description: "",
    startAt: now, durationMinutes: 60, planningZone: "UTC", status: "confirmed", location: "Garden", meetingUrl: "",
    mode: "in-person", createOperationKey: randomUUID(), createFingerprint: "fixture", createdAt: now, updatedAt: now }).run();
  app.db.insert(meetupPushEvent).values({ id: replyEvent, communityId: first, meetupId, kind: "reply", actorId: recipient,
    recipientId: recipient, deviceId: peerDevice, proposalRevision: 1, meetupVersion: 1, replyActors: [firstMember], dueAt: future, expiresAt: future }).run();
  app.db.insert(pushJob).values({ id: replyEvent, communityId: first, recipientId: recipient, actorId: recipient,
    category: "meetup", messageId: replyEvent, deviceId: peerDevice, availableAt: future, expiresAt: future }).run();

  const image = new Uint8Array(await sharp({ create: { width: 16, height: 8, channels: 3, background: "green" } }).png().toBuffer());
  async function upload(path: string) {
    const response = await app.request(path, { cookie: person.cookie, body: image, headers: {
      "idempotency-key": randomUUID(), "content-type": "application/octet-stream", "x-photo-consent": "true",
    } });
    expect(response.status).toBe(201);
    return chatPhotoUploadSchema.parse(await response.json()).id;
  }
  const chatImage = await upload(feed + "/photos");
  const imagePost = chatMessageSchema.parse(await (await published(feed + "/messages", { photoId: chatImage })).json());
  const quote = chatMessageSchema.parse(await (await published(feed + "/messages", { body: "A reply", quoteMessageId: imagePost.id }, peer.cookie)).json());
  const directImage = await upload(conversation + "/photos");
  const directImagePost = directMessageSchema.parse(await (await published(conversation + "/messages", { photoId: directImage })).json());
  const directQuote = directMessageSchema.parse(await (await published(conversation + "/messages", {
    body: "A private reply", quoteMessageId: directImagePost.id,
  }, peer.cookie)).json());
  const galleryImage = await upload(root + "/meetups/" + meetupId + "/photos");
  const galleryCard = chatMessageSchema.parse(await (await published(feed + "/messages", { meetupPhotoId: galleryImage })).json());
  const changesPath = feed + "/changes?after=";
  const beforeChanges = chatChangesSchema.parse(await (await app.request(changesPath + "0", { cookie: peer.cookie })).json()).nextCursor;

  const reportId = randomUUID();
  app.db.insert(chatMessageReport).values({ id: reportId, communityId: first, feed: "community", messageId: sharedPost.id, messageVersion: 1,
    reporterId: recipient, reportedId: firstMember, audience: "staff", operationKey: randomUUID(), fingerprint: "fixture",
    status: "resolved", outcome: "no-action", resolvedAt: now, resolvedByStaffId: person.accountId, submittedAt: now,
    expiresAt: future, evidenceText: "Previously reviewed evidence" }).run();
  app.db.insert(staffAccessLog).values({ id: reportId, staffAccountId: person.accountId, reportId, action: "resolve", createdAt: now }).run();
  app.db.insert(staffCommunityChange).values({ id: reportId, staffAccountId: person.accountId, communityId: first,
    kind: "plan", from: "standard", to: "standard", createdAt: now }).run();

  const backup = join(app.directory, "before.sqlite");
  await app.db.$client.backup(backup);

  function verifyDeletion() {
    expect(app.db.select().from(user).where(eq(user.id, person.accountId)).get()).toBeUndefined();
    expect(app.db.select().from(session).where(eq(session.userId, person.accountId)).all()).toEqual([]);
    expect(app.db.select().from(pushDevice).where(eq(pushDevice.accountId, person.accountId)).all()).toEqual([]);
    expect(app.db.select().from(pushDevice).where(eq(pushDevice.id, peerDevice)).get()).toBeDefined();
    expect(app.db.select().from(pushJob).where(eq(pushJob.id, job)).get()).toBeUndefined();
    expect(app.db.select().from(pushJob).where(eq(pushJob.id, replyEvent)).get()).toBeUndefined();
    expect(app.db.select().from(meetupPushEvent).where(eq(meetupPushEvent.id, replyEvent)).get()).toBeUndefined();
    expect(app.db.select().from(chatMessageReport).where(eq(chatMessageReport.id, reportId)).get())
      .toMatchObject({ resolvedByStaffId: null, evidenceText: "Previously reviewed evidence" });
    expect(app.db.select().from(staffAccessLog).where(eq(staffAccessLog.id, reportId)).get()).toMatchObject({ staffAccountId: null, reportId });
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
  expect(shared.items.find(({ id }) => id === imagePost.id)).toMatchObject({ body: null, photo: null, photoHidden: true });
  expect(shared.items.find(({ id }) => id === quote.id)).toMatchObject({ quote: { body: "This photo is no longer available.", unavailable: true } });
  const changes = chatChangesSchema.parse(await (await app.request(changesPath + beforeChanges, { cookie: peer.cookie })).json());
  expect(changes.changes.some(({ message }) => message.id === galleryCard.id && message.meetupPhoto?.available === false)).toBe(true);
  const direct = directConversationSchema.parse(await (await app.request(conversation, { cookie: peer.cookie })).json());
  expect(direct).toMatchObject({ otherMember: { displayName: "Deleted member", deleted: true }, canSend: false });
  const directPage = directMessagePageSchema.parse(await (await app.request(conversation + "/messages", { cookie: peer.cookie })).json());
  expect(directPage.items).toContainEqual(expect.objectContaining({ body: "Recipient keeps this", isOwn: false }));
  expect(directPage.items.find(({ id }) => id === directImagePost.id)).toMatchObject({ body: null, photo: null, photoHidden: true });
  expect(directPage.items.find(({ id }) => id === directQuote.id)).toMatchObject({ quote: { body: "This photo is no longer available.", unavailable: true } });
  const staffDetail = await app.request("/api/staff/communities/" + first, { cookie: peer.cookie });
  expect(await staffDetail.json()).toMatchObject({ changes: [{ id: reportId, by: "Deleted member" }] });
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

async function startup(databasePath: string) {
  const running = await createApp({
    databasePath, local: true, origin: "http://localhost:5173", secret: randomUUID(), nativeOrigins: [], staffEmails: [],
  }, { send: () => Promise.resolve(), close: () => undefined });
  await running.close();
}

function stage(name: string, backup: string) {
  const directory = join(app.directory, name);
  mkdirSync(directory);
  const path = join(directory, "test.sqlite");
  copyFileSync(backup, path);
  return { path, directory };
}

it("refuses missing ledgers, unexpected entries, corrupt receipts, and receipts named for another account", async () => {
  const person = await createPerson(app, "deletion-ledger-fixture@example.test");
  const owner = await createPerson(app, "deletion-ledger-owner@example.test");
  const communityId = await createCommunity(app, owner, "Ledger fixture");
  addMember(app, communityId, person, "Ledger member");
  expect((await app.request(url, { cookie: person.cookie, json: { password } })).status).toBe(200);
  const backup = join(app.directory, "ledger-test.sqlite");
  await app.db.$client.backup(backup);
  const missing = stage("missing-ledger", backup);
  await expect(startup(missing.path)).rejects.toThrow("The account deletion ledger is missing or invalid.");
  const empty = stage("empty-ledger", backup);
  deletionLedger(empty.path, true);
  await expect(startup(empty.path)).rejects.toThrow("The account deletion ledger is empty but the database contains deleted members.");
  for (const [name, file, contents, message] of [
    ["unexpected", "unexpected", "{}", "Unexpected account deletion ledger entry."],
    ["corrupt", "c".repeat(64) + ".json", "{", /JSON/u],
    ["wrong-file", "d".repeat(64) + ".json", '{"accountId":"another","profilePhotos":[]}', "Account deletion ledger entry does not match its filename."],
  ] as const) {
    const fixture = stage(name, backup);
    deletionLedger(fixture.path, true);
    writeFileSync(join(fixture.directory, "account-deletions", file), contents);
    await expect(startup(fixture.path)).rejects.toThrow(message);
  }
});

it("refuses a restored snapshot that predates the ownership change that allowed deletion", async () => {
  const owner = await createPerson(app, "deletion-old-owner@example.test");
  const coOwner = await createPerson(app, "deletion-new-owner@example.test");
  const communityId = await createCommunity(app, owner, "Before ownership change");
  const backup = join(app.directory, "before-other-owner.sqlite");
  await app.db.$client.backup(backup);
  const coOwnerId = addMember(app, communityId, coOwner, "New owner");
  app.db.update(membership).set({ role: "owner" }).where(eq(membership.id, coOwnerId)).run();
  expect((await app.request(url, { cookie: owner.cookie, json: { password } })).status).toBe(200);
  const fixture = stage("before-other-owner", backup);
  const ledger = deletionLedger(fixture.path, true);
  for (const receipt of deletionLedger(join(app.directory, "test.sqlite"), false).receipts()) ledger.record(receipt);
  await expect(startup(fixture.path)).rejects.toThrow("Account deletion replay requires a snapshot with the completed ownership changes.");
});
