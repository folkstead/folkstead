import { randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { z } from "zod";
import { communityPasswordResetLinkSchema } from "#contracts/account";
import { activityPageSchema } from "#contracts/activity-log";
import { chatChangesSchema, chatMessageSchema, chatPageSchema, chatPhotoUploadSchema } from "#contracts/chat";
import { chatReportPreviewSchema, chatReportReceiptSchema } from "#contracts/chat-reports";
import { communitySchema } from "#contracts/community";
import { directConversationListSchema, directConversationSchema, directMessagePageSchema } from "#direct-messages/contracts";
import { generatedInvitationSchema } from "#invitations/contracts";
import { CommunityPhotoFiles } from "#platform/api";
import { communityActivity, memberPhoto, memberPhotoRemoval, membership, user } from "#platform/api/schema";
import { account, activityIdea, availableToCall, chatPhoto, chatPushEvent, chatReadPosition, communityPasswordReset, dailyCheckInOccurrence, directBlock, directMute, meetup, meetupAttendanceSharing, meetupPhoto, notificationPreference,
  profileDateEntry, profileDateField, profileDateGrant, profileDateSettings, pushDevice, pushJob, quickInvite, quickInvitePushEvent, session, virtueCrewIdentity } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

const names = ["owner", "admin", "peer", "member"] as const;
type Name = typeof names[number];
const email = (name: Name) => `removal-${name}@example.test`;
const people = new Map<Name, { id: string; cookie: string }>();
let app: TestApp;

function person(name: Name) {
  const found = people.get(name);
  if (!found) throw new Error("Missing synthetic account");
  return found;
}

beforeAll(async () => {
  app = await openTestApp();
  for (const name of names) {
    await app.register(email(name));
    const row = app.db.select().from(user).where(eq(user.email, email(name))).get();
    if (!row) throw new Error("Missing synthetic account");
    people.set(name, { id: row.id, cookie: await app.signIn(email(name)) });
  }
});
afterAll(async () => app?.close());

async function scenario(label: string) {
  const cookie = person("owner").cookie;
  const guidelines = "Respect everyone.";
  const created = await app.request("/api/communities", { cookie, headers: { "idempotency-key": randomUUID() },
    json: { name: label, purpose: "Synthetic exercise", guidelines, displayName: "Owner", theme: "grove" } });
  expect(created.status).toBe(201);
  const { id } = communitySchema.parse(await created.json());
  const first = app.db.select({ id: membership.id }).from(membership).where(eq(membership.communityId, id)).get();
  if (!first) throw new Error("Missing owner membership");
  const members = { owner: first.id, admin: randomUUID(), peer: randomUUID(), member: randomUUID() };
  for (const name of ["admin", "peer", "member"] as const) {
    app.db.insert(membership).values({ id: members[name], communityId: id, accountId: person(name).id,
      displayName: `${label} ${name}`, role: name === "admin" ? "admin" : "member", createdAt: new Date() }).run();
  }
  const request = (name: Name, path: string, options: Parameters<TestApp["request"]>[1] = {}) => {
    const headers = new Headers(options.headers);
    headers.set("idempotency-key", randomUUID());
    return app.request(`/api/communities/${id}${path}`, { ...options, headers, cookie: person(name).cookie });
  };
  const remove = (name: Name, membershipId: string = members.member, json: object = { reason: "member-request", expectedAccessVersion: 0 }) =>
    request(name, "/members/" + membershipId, { method: "DELETE", json });
  return { id, members, request, remove, guidelines };
}

it("uses the current delegated permission, scope, role hierarchy, reason and reviewed access version", async () => {
  const s = await scenario("Removal permission");
  const other = await scenario("Other removal permission");
  const permission = (allowed: boolean) => s.request("owner", "/settings/admin-permissions", {
    method: "PATCH", json: { permission: "removeMembers", allowed, expectedAllowed: !allowed },
  });
  expect((await s.remove("admin", s.members.member, { reason: "private note", expectedAccessVersion: 0 })).status).toBe(400);
  expect((await s.remove("admin", s.members.member, { reason: "other", expectedAccessVersion: 0, notes: "content" })).status).toBe(400);
  expect((await s.remove("admin", s.members.member, { reason: "other", expectedAccessVersion: 1 })).status).toBe(409);
  for (const [who, target] of [["admin", s.members.owner], ["admin", s.members.admin], ["owner", s.members.owner],
    ["peer", s.members.member], ["owner", other.members.member]] as const) {
    expect((await s.remove(who, target)).status).toBe(404);
  }
  expect((await permission(false)).status).toBe(200);
  expect((await s.remove("admin")).status).toBe(404);
  expect((await other.remove("admin")).status).toBe(204);
  expect((await permission(true)).status).toBe(200);
  expect((await s.request("owner", `/members/${s.members.member}/access`, { method: "PATCH", json: { status: "suspended", expectedAccessVersion: 0 } })).status).toBe(200);
  expect((await s.remove("admin")).status).toBe(409);
  expect((await s.remove("admin", s.members.member, { reason: "abuse", expectedAccessVersion: 1 })).status).toBe(204);
  expect((await s.remove("owner", s.members.admin)).status).toBe(204);
  expect((await s.remove("owner", s.members.admin)).status).toBe(404);
  const result = await s.request("owner", "/admin/activity/search", { json: { name: "Removal permission member" } });
  const entries = activityPageSchema.parse(await result.json()).items.filter(({ kind }) => kind === "member-removed");
  expect(entries).toMatchObject([{ actorName: "Removal permission admin", subjectName: "Removal permission member", reason: "Abuse" }]);
});

it("detaches identity, keeps scoped history and counterpart visibility, and rejoins with a new membership", async () => {
  const s = await scenario("Retained history");
  const other = await scenario("Other retained history");
  const { id: communityId, members } = s;
  const now = new Date();
  const startAt = new Date(now.getTime() + 86_400_000);
  const past = new Date(now.getTime() - 86_400_000);
  const memberAccount = person("member").id;
  const signedIn = app.db.select().from(session).where(eq(session.userId, memberAccount)).get();
  if (!signedIn) throw new Error("Missing synthetic session");
  const credential = app.db.select().from(account).where(eq(account.userId, memberAccount)).get();
  const deviceId = randomUUID();
  app.db.insert(pushDevice).values({ id: deviceId, sessionId: signedIn.id, accountId: memberAccount,
    endpoint: `https://notifications.example.test/${deviceId}`, p256dh: "fixture", auth: "fixture", quietFrom: "22:00" }).run();
  app.db.insert(notificationPreference).values([{ membershipId: members.member, muted: true }, { membershipId: other.members.member, muted: true }]).run();
  app.db.insert(availableToCall).values([{ communityId, membershipId: members.member, createdAt: now },
    { communityId: other.id, membershipId: other.members.member, createdAt: now }]).run();
  app.db.insert(meetupAttendanceSharing).values({ communityId, memberId: members.member, shown: false }).run();
  const fieldId = randomUUID();
  app.db.insert(profileDateSettings).values({ communityId, revision: 1 }).onConflictDoNothing().run();
  app.db.insert(profileDateField).values({ id: fieldId, communityId, name: "Private date", helpText: "", format: "full-date", position: 0, archived: false }).run();
  app.db.insert(profileDateEntry).values([{ communityId, fieldId, membershipId: members.member, value: "2001-02-03", shared: false, version: 1 },
    { communityId, fieldId, membershipId: members.peer, value: "2000-01-02", shared: false, version: 1 }]).run();
  app.db.insert(profileDateGrant).values({ communityId, fieldId, membershipId: members.peer, recipientId: members.member }).run();
  app.db.insert(virtueCrewIdentity).values({ communityId, sourceKind: "member", sourceId: 1, membershipId: members.member,
    emailKey: email("member"), googleSubject: "synthetic-subject" }).run();

  const shared = await s.request("member", "/chat/community/messages", { json: { body: "A post that stays" } });
  expect(shared.status).toBe(201);
  const discussion = await s.request("member", "/threads", { json: { title: "A topic that stays", body: "A discussion post that stays" } });
  expect(discussion.status).toBe(201);
  const opened = await s.request("member", "/direct-messages", { json: { memberId: members.peer } });
  expect(opened.status).toBe(200);
  const { id: conversationId } = directConversationSchema.parse(await opened.json());
  const dm = "/direct-messages/" + conversationId;
  expect((await s.request("member", dm + "/messages", { json: { body: "Private counterpart history" } })).status).toBe(201);
  app.db.insert(directBlock).values([{ communityId, conversationId, blockerId: members.member, createdAt: now },
    { communityId, conversationId, blockerId: members.peer, createdAt: now }]).run();
  app.db.insert(directMute).values({ communityId, conversationId, memberId: members.member }).run();

  const slots = [startAt, past].map((time) => ({ communityId, startAt: time, id: randomUUID(), organizerId: members.member,
    createOperationKey: randomUUID(), createFingerprint: "fixture", durationMinutes: 60, mode: "online" as const,
    status: "confirmed" as const, planningZone: "UTC", location: "", meetingUrl: "https://meet.example.test/room",
    title: "A Meetup that stays", description: "Synthetic Meetup", createdAt: past, updatedAt: past }));
  app.db.insert(meetup).values(slots).run();
  const [upcoming, prior] = slots;
  if (!upcoming || !prior) throw new Error("Missing Meetups");
  const quickId = randomUUID();
  app.db.insert(quickInvite).values({ id: quickId, communityId, startAt, organizerId: members.member, createOperationKey: randomUUID(),
    createFingerprint: "fixture", mode: "in-person", place: "Private quick invite", address: "Fixture", title: "Quick history" }).run();
  const ideaId = randomUUID();
  app.db.insert(activityIdea).values({ id: ideaId, communityId, authorId: members.member, organizerId: members.member,
    title: "Idea history", description: "Existing content", createdAt: past, expiresAt: startAt,
    createOperationKey: randomUUID(), createFingerprint: "fixture" }).run();
  const eventId = randomUUID();
  app.db.insert(quickInvitePushEvent).values({ id: eventId, communityId, inviteId: quickId, inviteVersion: 1, deviceId,
    actorId: members.member, recipientId: members.peer, kind: "posted", expiresAt: startAt }).run();
  app.db.insert(pushJob).values([{ id: randomUUID(), category: "quick-invite", messageId: eventId, communityId, deviceId,
    actorId: members.peer, recipientId: members.member, expiresAt: startAt, availableAt: startAt },
  { id: randomUUID(), category: "direct-message", messageId: randomUUID(), communityId: other.id, deviceId,
    actorId: other.members.peer, recipientId: other.members.member, expiresAt: startAt, availableAt: startAt }]).run();
  const chatEventId = randomUUID();
  const otherChatEventId = randomUUID();
  app.db.insert(chatPushEvent).values([
    { id: chatEventId, communityId, deviceId, messageId: randomUUID(), actorId: members.peer, recipientId: members.member,
      category: "community-chat", place: "community", timingRevision: 0, expiresAt: startAt },
    { id: otherChatEventId, communityId: other.id, deviceId, messageId: randomUUID(), actorId: other.members.peer, recipientId: other.members.member,
      category: "community-chat", place: "community", timingRevision: 0, expiresAt: startAt },
  ]).run();
  const otherCheckInId = randomUUID();
  const checkIn = { sessionId: signedIn.id, deviceId, localDate: "2026-12-14", slot: 0, dueAt: now, timingRevision: 0, timeZone: "UTC" };
  app.db.insert(dailyCheckInOccurrence).values([
    { ...checkIn, id: randomUUID(), communityId, recipientId: members.member },
    { ...checkIn, id: otherCheckInId, communityId: other.id, recipientId: other.members.member },
  ]).run();

  expect((await s.remove("admin")).status).toBe(204);
  expect(app.db.select().from(membership).where(eq(membership.id, members.member)).get()).toMatchObject({
    accountId: null, displayName: "Former member", status: "revoked", createOperationKey: null, createRequestFingerprint: null,
  });
  expect(app.db.select().from(profileDateEntry).where(eq(profileDateEntry.communityId, communityId)).all()).toMatchObject([
    { membershipId: members.peer, value: "2000-01-02", version: 2 },
  ]);
  expect(app.db.select().from(profileDateGrant).where(eq(profileDateGrant.communityId, communityId)).all()).toEqual([]);
  expect(app.db.select().from(meetupAttendanceSharing).where(eq(meetupAttendanceSharing.communityId, communityId)).all()).toEqual([]);
  expect(app.db.select().from(directMute).where(eq(directMute.conversationId, conversationId)).all()).toEqual([]);
  expect(app.db.select().from(directBlock).where(eq(directBlock.conversationId, conversationId)).all()).toMatchObject([{ blockerId: members.peer }]);
  expect(app.db.select().from(pushJob).where(eq(pushJob.deviceId, deviceId)).all()).toMatchObject([{ communityId: other.id }]);
  expect(app.db.select().from(quickInvitePushEvent).where(eq(quickInvitePushEvent.id, eventId)).get()).toBeUndefined();
  expect(app.db.select().from(chatPushEvent).where(eq(chatPushEvent.deviceId, deviceId)).all()).toMatchObject([{ id: otherChatEventId }]);
  expect(app.db.select().from(dailyCheckInOccurrence).where(eq(dailyCheckInOccurrence.sessionId, signedIn.id)).all())
    .toMatchObject([{ id: otherCheckInId }]);
  expect(app.db.select().from(notificationPreference).where(eq(notificationPreference.membershipId, members.member)).get()).toBeUndefined();
  expect(app.db.select().from(notificationPreference).where(eq(notificationPreference.membershipId, other.members.member)).get()?.muted).toBe(true);
  expect(app.db.select().from(availableToCall).where(eq(availableToCall.membershipId, members.member)).get()).toBeUndefined();
  expect(app.db.select().from(availableToCall).where(eq(availableToCall.membershipId, other.members.member)).get()).toBeDefined();
  expect(app.db.select().from(virtueCrewIdentity).where(eq(virtueCrewIdentity.membershipId, members.member)).get()).toMatchObject({
    sourceId: 1, emailKey: null, googleSubject: null,
  });
  expect(app.db.select().from(account).where(eq(account.userId, memberAccount)).get()).toEqual(credential);
  expect(app.db.select().from(pushDevice).where(eq(pushDevice.id, deviceId)).get()).toMatchObject({ sessionId: signedIn.id, quietFrom: "22:00" });
  expect((await app.request("/api/session", { cookie: person("member").cookie })).status).toBe(200);
  expect((await other.request("member", "/members")).status).toBe(200);

  const chat = chatPageSchema.parse(await (await s.request("peer", "/chat/community/messages")).json());
  expect(chat.items).toContainEqual(expect.objectContaining({ author: null, body: "A post that stays" }));
  const threads: unknown = await (await s.request("peer", "/threads")).json();
  expect(threads).toMatchObject({ items: [expect.objectContaining({ authorDisplayName: "Former member", title: "A topic that stays" })] });
  expect((await s.request("owner", dm)).status).toBe(404);
  expect((await s.request("member", dm)).status).toBe(404);
  const survivor = directConversationSchema.parse(await (await s.request("peer", dm)).json());
  expect(survivor).toMatchObject({ otherMember: { displayName: null }, blockedByMe: true, canSend: false });
  const messages = directMessagePageSchema.parse(await (await s.request("peer", dm + "/messages")).json());
  expect(messages.items).toMatchObject([{ isOwn: false, body: "Private counterpart history" }]);
  expect((await s.request("peer", dm + "/messages", { json: { body: "Cannot send" } })).status).toBe(409);
  for (const room of [upcoming, prior]) {
    const detail = await s.request("admin", "/meetups/" + room.id);
    expect(await detail.json()).toMatchObject({ organizerDisplayName: null, status: "confirmed", canEdit: true, canConfirm: false, canReschedule: false });
    expect((await s.request("member", "/meetups/" + room.id)).status).toBe(404);
  }
  expect((await s.request("owner", `/meetups/${upcoming.id}/cancel`, { json: { expectedVersion: 1 } })).status).toBe(200);
  expect((await s.request("peer", `/meetups/quick-invites/${quickId}`)).status).toBe(404);
  expect(app.db.select().from(quickInvite).where(eq(quickInvite.id, quickId)).get()?.cancelledAt).toBeInstanceOf(Date);
  expect((await s.request("peer", `/activity-ideas/${ideaId}`)).status).toBe(404);
  expect(app.db.select().from(activityIdea).where(eq(activityIdea.id, ideaId)).get()).toMatchObject({ title: "Idea history", organizerId: null });

  const generated = await s.request("owner", "/invitations/generate", { json: { email: email("member") } });
  expect(generated.status).toBe(201);
  const token = new URL(generatedInvitationSchema.parse(await generated.json()).url).pathname;
  expect((await app.request(`/api${token}/accept`, { cookie: person("member").cookie,
    json: { displayName: "A new local identity", guidelinesAccepted: true, guidelines: s.guidelines } })).status).toBe(201);
  const fresh = app.db.select().from(membership).where(and(eq(membership.accountId, memberAccount), eq(membership.communityId, communityId))).get();
  expect(fresh).toMatchObject({ displayName: "A new local identity", status: "active", role: "member" });
  expect(fresh?.id).not.toBe(members.member);
  expect((await s.request("member", dm)).status).toBe(404);
  expect((await s.request("member", `/members/${members.member}/profile`)).status).toBe(404);
  expect(chatPageSchema.parse(await (await s.request("member", "/chat/community/messages")).json()).items)
    .toContainEqual(expect.objectContaining({ author: null, body: "A post that stays" }));
  expect(app.db.$client.pragma("foreign_key_check")).toEqual([]);
});

it("invalidates recovery links for the removed subject or issuer within the affected community", async () => {
  const current = await scenario("Removal recovery");
  const other = await scenario("Other removal recovery");
  const oldPassword = "initial-test-password";
  const newPassword = "different-test-password";
  async function enableEmailFree(s: typeof current) {
    const response = await s.request("owner", "/settings/email-policy", {
      method: "PATCH", json: { emailPolicy: "no-email-required", expectedPolicy: "verified-email-required" },
    });
    expect(response.status).toBe(200);
  }
  async function admit(s: typeof current, username: string) {
    const generated = await s.request("owner", "/invitations/generate-unbound", { json: { operationId: randomUUID() } });
    expect(generated.status).toBe(201);
    const { url } = z.object({ url: z.url() }).parse(await generated.json());
    const joined = await app.request("/api" + new URL(url).pathname + "/enrollment", { json: {
      username, password: oldPassword, enrollmentKey: randomBytes(32).toString("base64url"), ageConfirmed: true,
      acceptance: { displayName: username, guidelines: s.guidelines, guidelinesAccepted: true },
    } });
    expect(joined.status).toBe(201);
    const row = app.db.select({ id: membership.id }).from(membership)
      .where(and(eq(membership.communityId, s.id), eq(membership.displayName, username))).get();
    if (!row) throw new Error("Missing admitted membership");
    const response = await s.request("admin", "/members/" + row.id + "/password-reset-link", { method: "POST" });
    expect(response.status).toBe(201);
    const link = communityPasswordResetLinkSchema.parse(await response.json());
    const token = new URLSearchParams(new URL(link.url).hash.slice(1)).get("communityReset");
    if (!token) throw new Error("Missing reset token");
    return { id: row.id, token };
  }
  await enableEmailFree(current);
  await enableEmailFree(other);
  const subject = await admit(current, "removed-subject");
  const issued = await admit(current, "surviving-subject");
  const retained = await admit(other, "other-subject");
  const redeem = (token: string) => app.request("/api/auth/redeem-community-password-reset", { json: { token, password: newPassword } });
  expect((await current.remove("owner", subject.id)).status).toBe(204);
  expect(app.db.select().from(communityPasswordReset).all()).toMatchObject(expect.arrayContaining([
    expect.objectContaining({ subjectId: issued.id }), expect.objectContaining({ subjectId: retained.id }),
  ]));
  expect((await redeem(subject.token)).status).toBe(400);
  expect((await app.request("/api/auth/sign-in/username", { json: { username: "removed-subject", password: oldPassword } })).status).toBe(200);
  expect((await current.remove("owner", current.members.admin)).status).toBe(204);
  expect(app.db.select().from(communityPasswordReset).all()).toMatchObject([
    { subjectId: retained.id, communityId: other.id, actorId: other.members.admin },
  ]);
  expect((await redeem(issued.token)).status).toBe(400);
  expect((await redeem(retained.token)).status).toBe(200);
});

it("rolls back a failed removal and retries committed profile-photo cleanup on restart", async () => {
  const s = await scenario("Durable removal");
  const image = await sharp({ create: { width: 64, height: 64, channels: 3, background: "blue" } }).png().toBuffer();
  const path = "/members/" + s.members.member + "/photo";
  const upload = await s.request("member", "/members/me/photo?x=0&y=0&size=1", {
    method: "PUT", body: new Uint8Array(image), headers: { "content-type": "application/octet-stream" },
  });
  expect(upload.status).toBe(200);
  const photo = app.db.select().from(memberPhoto).where(eq(memberPhoto.membershipId, s.members.member)).get();
  if (!photo) throw new Error("Missing synthetic profile photo");
  const file = join(app.directory, "profile-photos", s.id, photo.storageKey + ".webp");
  const activity = () => app.db.select().from(communityActivity).where(and(eq(communityActivity.communityId, s.id), eq(communityActivity.kind, "member-removed"))).all();
  app.db.$client.exec(`CREATE TRIGGER synthetic_remove_failure BEFORE UPDATE OF account_id ON membership
    WHEN NEW.account_id IS NULL BEGIN SELECT RAISE(ABORT, 'synthetic late failure'); END;`);
  try {
    expect((await s.remove("owner")).status).toBe(500);
    expect((await s.request("peer", path)).status).toBe(200);
    expect(app.db.select().from(memberPhotoRemoval).all()).toEqual([]);
    expect(activity()).toEqual([]);
    expect(existsSync(file)).toBe(true);
  } finally {
    app.db.$client.exec("DROP TRIGGER synthetic_remove_failure");
  }

  const discard = vi.spyOn(CommunityPhotoFiles.prototype, "discard").mockRejectedValueOnce(new Error("synthetic filesystem failure"));
  try {
    expect((await s.remove("owner")).status).toBe(204);
    expect((await s.request("peer", path)).status).toBe(404);
    expect(app.db.select().from(memberPhoto).where(eq(memberPhoto.membershipId, s.members.member)).get()).toBeUndefined();
    expect(app.db.select().from(memberPhotoRemoval).all()).toEqual([{ storageKey: photo.storageKey, communityId: s.id }]);
    expect(existsSync(file)).toBe(true);
    expect(activity()).toHaveLength(1);
  } finally {
    discard.mockRestore();
  }
  await app.restart();
  expect(existsSync(file)).toBe(false);
  expect(app.db.select().from(memberPhotoRemoval).all()).toEqual([]);
  expect(activity()).toHaveLength(1);
});

it("withdraws gallery photos and Chat previews while keeping reported evidence for the existing audience", async () => {
  const s = await scenario("Removal with Meetup photos");
  const { id: communityId, members } = s;
  app.db.transaction((tx) => app.memberLifecycle().joined(tx, { communityId, membershipId: members.member }));
  const now = new Date();
  const meetupId = randomUUID();
  app.db.insert(meetup).values({
    id: meetupId, communityId, organizerId: members.owner, createOperationKey: randomUUID(), createFingerprint: "fixture",
    title: "Walk with photos", description: "", startAt: now, planningZone: "UTC", durationMinutes: 60,
    mode: "in-person", location: "Garden", meetingUrl: "", status: "confirmed", createdAt: now, updatedAt: now,
  }).run();
  const album = "/meetups/" + meetupId + "/photos";
  const image = new Uint8Array(await sharp({ create: { width: 16, height: 8, channels: 3, background: "green" } }).png().toBuffer());
  async function upload(name: Name) {
    const response = await s.request(name, album, {
      body: image, headers: { "content-type": "application/octet-stream", "x-photo-consent": "true" },
    });
    expect(response.status).toBe(201);
    const { id } = chatPhotoUploadSchema.parse(await response.json());
    const row = app.db.select().from(chatPhoto).where(eq(chatPhoto.id, id)).get();
    if (!row) throw new Error("Missing uploaded Meetup photo");
    return row;
  }
  const reported = await upload("member");
  const unreported = await upload("member");
  const survivingPhoto = await upload("peer");
  const photoFile = (storageKey: string) => join(app.directory, "chat-photos", communityId, storageKey + ".webp");
  const photoPath = album + "/" + reported.id;
  const card = chatMessageSchema.parse(await (await s.request("member", "/chat/community/messages", { json: { meetupPhotoId: reported.id } })).json());
  expect(card.meetupPhoto).toMatchObject({ available: true, id: reported.id });
  const quote = chatMessageSchema.parse(await (await s.request("peer", "/chat/community/messages", {
    json: { quoteMessageId: card.id, body: "Thanks for sharing" },
  })).json());
  const changes = async (cursor: number) => chatChangesSchema.parse(await (await s.request("peer", "/chat/community/changes?after=" + cursor)).json());
  const before = (await changes(0)).nextCursor;
  const preview = chatReportPreviewSchema.parse(await (await s.request("peer", photoPath + "/report-preview")).json());
  expect(preview.audience).toBe("moderators");
  const report = chatReportReceiptSchema.parse(await (await s.request("peer", photoPath + "/reports", {
    json: { expectedMessageVersion: preview.messageVersion, expectedAudience: preview.audience, reason: "Please review this photo." },
  })).json());
  const reportPhoto = "/chat/reports/" + report.id + "/photo";
  expect((await s.request("owner", reportPhoto)).status).toBe(200);
  expect((await s.request("admin", reportPhoto)).status).toBe(200);
  const switchPhotos = (enabled: boolean) => s.request("owner", "/features/meetup-photos", {
    method: "PATCH", json: { mode: enabled ? "on" : "off", expectedMode: enabled ? "off" : "on" },
  });

  const stored = (id: string) => app.db.select().from(chatPhoto).where(eq(chatPhoto.id, id)).get();
  const publication = (id: string) => app.db.select().from(meetupPhoto).where(eq(meetupPhoto.id, id)).get();
  const positions = () => app.db.select().from(chatReadPosition).where(and(
    eq(chatReadPosition.communityId, communityId), eq(chatReadPosition.memberId, members.member),
  )).all();
  expect(positions()).not.toEqual([]);
  expect((await switchPhotos(false)).status).toBe(200);
  app.db.$client.exec(`CREATE TRIGGER synthetic_photo_removal_rollback BEFORE UPDATE OF account_id ON membership
    WHEN NEW.account_id IS NULL BEGIN SELECT RAISE(ABORT, 'synthetic late photo withdrawal failure'); END;`);
  try {
    expect((await s.remove("owner")).status).toBe(500);
    expect(publication(reported.id)?.removedAt).toBeNull();
    expect(stored(unreported.id)?.discardedAt).toBeNull();
    expect(existsSync(photoFile(unreported.storageKey))).toBe(true);
    expect(positions()).not.toEqual([]);
  } finally {
    app.db.$client.exec("DROP TRIGGER synthetic_photo_removal_rollback");
  }

  const discard = vi.spyOn(CommunityPhotoFiles.prototype, "discard").mockRejectedValueOnce(new Error("synthetic gallery filesystem failure"));
  try {
    expect((await s.remove("owner")).status).toBe(204);
    const pendingFile = stored(unreported.id);
    expect(pendingFile?.discardedAt).toBeInstanceOf(Date);
    expect(pendingFile?.fileRemovedAt).toBeNull();
    expect(existsSync(photoFile(unreported.storageKey))).toBe(true);
  } finally {
    discard.mockRestore();
  }
  await app.restart();
  expect(publication(reported.id)?.removedAt).toBeInstanceOf(Date);
  expect(publication(unreported.id)?.removedAt).toBeInstanceOf(Date);
  expect(publication(survivingPhoto.id)?.removedAt).toBeNull();
  const retainedFile = stored(reported.id);
  expect(retainedFile?.discardedAt).toBeInstanceOf(Date);
  expect(retainedFile).toMatchObject({ retainUntil: new Date(report.expiresAt), fileRemovedAt: null });
  const removedFile = stored(unreported.id);
  expect(removedFile?.discardedAt).toBeInstanceOf(Date);
  expect(removedFile?.fileRemovedAt).toBeInstanceOf(Date);
  expect(existsSync(photoFile(reported.storageKey))).toBe(true);
  expect(existsSync(photoFile(unreported.storageKey))).toBe(false);
  expect(positions()).toEqual([]);
  expect((await switchPhotos(true)).status).toBe(200);
  expect((await s.request("peer", photoPath + "/content")).status).toBe(404);
  expect((await s.request("peer", album + "/" + survivingPhoto.id + "/content")).status).toBe(200);
  for (const name of ["member", "peer"] as const) {
    expect((await s.request(name, reportPhoto)).status).toBe(404);
  }
  expect((await s.request("admin", reportPhoto)).status).toBe(200);
  expect((await s.request("owner", reportPhoto)).headers.get("content-type")).toBe("image/webp");
  const withdrawn = (await changes(before)).changes.find(({ message }) => message.id === card.id);
  expect(withdrawn?.message).toMatchObject({ meetupPhoto: { available: false }, author: null });
  const chat = chatPageSchema.parse(await (await s.request("peer", "/chat/community/messages")).json());
  expect(chat.items.find(({ id }) => id === quote.id)?.quote).toMatchObject({ body: null, unavailable: true });
});

it("keeps the last line of a direct conversation for the member who stays after the other is removed", async () => {
  const s = await scenario("Removal last line");
  const opened = await s.request("peer", "/direct-messages", { method: "POST", json: { memberId: s.members.member } });
  expect(opened.status).toBe(200);
  const { id } = directConversationSchema.parse(await opened.json());
  expect((await s.request("peer", `/direct-messages/${id}/messages`, { method: "POST", json: { body: "See you at the hall" } })).status).toBe(201);
  expect((await s.request("member", `/direct-messages/${id}/messages`, { method: "POST", json: { body: "I will bring the **keys**" } })).status).toBe(201);
  expect((await s.remove("owner")).status).toBeLessThan(300);
  const list = directConversationListSchema.parse(await (await s.request("peer", "/direct-messages")).json());
  expect(list.items).toMatchObject([{ id, otherMember: { displayName: null }, canSend: false, lastMessage: { isOwn: false, kind: "text", text: "I will bring the keys" } }]);
  expect((await s.request("member", "/direct-messages")).status).toBe(404);
  expect(await (await s.request("owner", "/direct-messages")).text()).not.toContain("keys");
});
