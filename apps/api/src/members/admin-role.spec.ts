import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { chatMessageSchema } from "../../../../libs/contracts/src/chat.js";
import { chatReportReceiptSchema } from "#chat/contracts";
import { generatedInvitationSchema } from "#invitations/contracts";
import { profileDateEntry, profileDateField, profileDateSettings } from "#profile-dates/api";
import { meetupDetailSchema, meetupWriteResultSchema } from "../../../../libs/contracts/src/meetup.js";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { openTestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let owner: string;
let admin: string;
let regular: string;
let peer: string;
let communityId: string;
let otherId: string;
let nomineeId: string;
let peerId: string;
let memberId: string;

const settings = "/settings/admin-permissions";
const details = "/settings/details";
const profileFields = "/profile-dates/settings";
const announcements = "/chat/announcements/messages";

async function createCommunity(name: string, cookie: string) {
  const response = await app.request("/api/communities", {
    cookie, headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Meet people", guidelines: "Be kind", displayName: "Organizer", theme: "grove" },
  });
  expect(response.status).toBe(201);
  return communitySchema.parse(await response.json()).id;
}

function request(cookie: string, path: string, json?: object, id = communityId, method = json ? "PATCH" : "GET") {
  return app.request("/api/communities/" + id + path, {
    cookie, method, headers: { "idempotency-key": randomUUID() }, ...(json ? { json } : {}),
  });
}

function join(id: string, name: string) {
  const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, name + "@example.test")).get();
  if (!account) throw new Error("Missing test account for " + name);
  const member = randomUUID();
  app.db.insert(membership).values({
    id: member, accountId: account.id, communityId: id, displayName: name, role: "member", createdAt: new Date(),
  }).run();
  return member;
}

const rolePath = (id: string) => "/members/" + id + "/role";
const accessPath = (id: string) => "/members/" + id + "/access";
const permission = (key: string, allowed: boolean) => request(owner, settings, { permission: key, allowed, expectedAllowed: !allowed });
const postAnnouncement = (cookie: string, id = communityId) => request(cookie, announcements, { body: "News for members" }, id, "POST");

beforeAll(async () => {
  app = await openTestApp();
  for (const name of ["role-owner", "role-admin", "role-peer", "role-member"]) await app.register(name + "@example.test");
  [owner, admin, peer, regular] = await Promise.all([
    app.signIn("role-owner@example.test"), app.signIn("role-admin@example.test"),
    app.signIn("role-peer@example.test"), app.signIn("role-member@example.test"),
  ]);
  communityId = await createCommunity("Community with admins", owner);
  otherId = await createCommunity("Other community", owner);
  nomineeId = join(communityId, "role-admin");
  peerId = join(communityId, "role-peer");
  memberId = join(communityId, "role-member");
  join(otherId, "role-admin");
});

afterAll(async () => app?.close());

it("applies roles and independently configurable permissions only within the membership's community", async () => {
  expect((await request(admin, "/members/access")).status).toBe(404);
  expect((await request(admin, rolePath(nomineeId), { role: "admin", expectedAccessVersion: 0 })).status).toBe(404);
  const appointed = await request(owner, rolePath(nomineeId), { role: "admin", expectedAccessVersion: 0 });
  expect(appointed.status).toBe(200);
  expect(await appointed.json()).toMatchObject({ role: "admin", status: "active", accessVersion: 1 });
  expect((await request(owner, rolePath(peerId), { role: "admin", expectedAccessVersion: 0 })).status).toBe(200);
  const initial = await request(owner, settings);
  expect(initial.status).toBe(200);
  expect(await initial.json()).toEqual({ announcements: true, settings: true, profileFields: true, activityLog: true, removeMembers: true, memberReminders: true, addMembers: true });
  expect((await request(admin, settings)).status).toBe(404);
  expect((await request(admin, settings, { permission: "settings", allowed: false, expectedAllowed: true })).status).toBe(404);

  expect((await request(admin, "/members/access")).status).toBe(200);
  expect((await request(regular, "/members/access")).status).toBe(404);
  expect((await request(admin, "/members/access", undefined, otherId)).status).toBe(404);
  expect((await request(admin, "/invitations")).status).toBe(200);
  expect((await request(admin, "/invitations", undefined, otherId)).status).toBe(404);
  const generated = await request(admin, "/invitations/generate", { email: "role-invite@example.test" }, communityId, "POST");
  expect(generated.status).toBe(201);
  const { invitation } = generatedInvitationSchema.parse(await generated.json());
  expect((await request(admin, "/invitations/" + invitation.id, undefined, otherId, "DELETE")).status).toBe(404);
  expect((await request(admin, "/invitations/" + invitation.id, undefined, communityId, "DELETE")).status).toBe(204);
  expect((await request(admin, accessPath(peerId), { status: "suspended", expectedAccessVersion: 1 })).status).toBe(404);
  expect((await request(peer, rolePath(nomineeId), { role: "member", expectedAccessVersion: 1 })).status).toBe(404);
  const ownerMember = app.db.select().from(membership).where(eq(membership.communityId, communityId)).all().find(({ role }) => role === "owner");
  if (!ownerMember) throw new Error("Missing owner membership");
  expect((await request(admin, accessPath(ownerMember.id), { status: "suspended", expectedAccessVersion: 0 })).status).toBe(404);
  expect((await request(admin, accessPath(memberId), { status: "suspended", expectedAccessVersion: 0 })).status).toBe(200);
  expect((await request(regular, "/members/choices")).status).toBe(404);
  expect((await request(admin, accessPath(memberId), { status: "active", expectedAccessVersion: 1 })).status).toBe(200);
  expect((await request(admin, profileFields)).status).toBe(200);
  expect((await request(admin, "/settings/chat-history", { chatHistory: "after-join", expectedChatHistory: "all" })).status).toBe(404);
  const fieldId = randomUUID();
  app.db.insert(profileDateSettings).values({ communityId, revision: 1 }).onConflictDoNothing().run();
  app.db.insert(profileDateField).values({
    id: fieldId, communityId, sectionId: null, name: "Private date", helpText: "", format: "month-day", archived: false, position: 0,
  }).run();
  app.db.insert(profileDateEntry).values({ communityId, membershipId: memberId, fieldId, value: "02-03", shared: false, version: 1 }).run();
  const profile = await request(admin, "/members/" + memberId + "/profile");
  expect(profile.status).toBe(200);
  expect(await profile.json()).toMatchObject({ displayName: "role-member", fields: [] });
  const adminProfile = await request(regular, "/members/" + nomineeId + "/profile");
  expect(adminProfile.status).toBe(200);
  expect(await adminProfile.json()).toMatchObject({ admin: true, owner: false });
  const newDetails = {
    name: "Renamed community", purpose: "Meet people", guidelines: "Be kind",
    expected: { name: "Community with admins", purpose: "Meet people", guidelines: "Be kind" },
  };
  expect((await request(admin, details, newDetails)).status).toBe(200);
  expect((await postAnnouncement(admin)).status).toBe(201);
  expect((await postAnnouncement(admin, otherId)).status).toBe(404);

  expect((await permission("settings", false)).status).toBe(200);
  expect((await request(admin, details, newDetails)).status).toBe(404);
  expect((await request(admin, profileFields)).status).toBe(200);
  expect((await permission("profileFields", false)).status).toBe(200);
  expect((await request(admin, profileFields)).status).toBe(404);
  expect((await postAnnouncement(admin)).status).toBe(201);
  expect((await permission("announcements", false)).status).toBe(200);
  expect((await postAnnouncement(admin)).status).toBe(404);
  expect((await request(admin, announcements)).status).toBe(200);
  expect((await postAnnouncement(owner)).status).toBe(201);
  expect((await permission("activityLog", false)).status).toBe(200);
  expect(await (await request(owner, settings)).json()).toEqual({ announcements: false, settings: false, profileFields: false, activityLog: false, removeMembers: true, memberReminders: true, addMembers: true });
  expect((await request(admin, "/members/access")).status).toBe(200);
  expect((await request(owner, profileFields)).status).toBe(200);
  for (const key of ["announcements", "settings", "profileFields", "activityLog"]) {
    expect((await permission(key, true)).status).toBe(200);
  }
  expect((await postAnnouncement(admin)).status).toBe(201);
  expect((await request(admin, profileFields)).status).toBe(200);
  expect((await request(admin, "/features")).status).toBe(200);

  expect((await request(owner, rolePath(nomineeId), { role: "member", expectedAccessVersion: 1 })).status).toBe(200);
  expect((await request(admin, "/members/access")).status).toBe(404);
  expect((await request(admin, "/members/choices")).status).toBe(200);
  expect((await request(owner, rolePath(nomineeId), { role: "admin", expectedAccessVersion: 2 })).status).toBe(200);
  const suspended = await request(owner, accessPath(nomineeId), { status: "suspended", expectedAccessVersion: 3 });
  expect(suspended.status).toBe(200);
  expect(await suspended.json()).toMatchObject({ role: "member", status: "suspended", accessVersion: 4 });
  expect((await request(admin, "/members/choices")).status).toBe(404);
  expect((await request(admin, "/members/choices", undefined, otherId)).status).toBe(200);
  expect((await request(owner, rolePath(nomineeId), { role: "admin", expectedAccessVersion: 4 })).status).toBe(404);
  expect((await request(peer, accessPath(nomineeId), { status: "active", expectedAccessVersion: 4 })).status).toBe(200);
  expect((await request(admin, "/members/access")).status).toBe(404);
});

it("routes reports about admins to other current reviewers and preserves earlier owner-only disclosures", async () => {
  const id = await createCommunity("Community moderation", owner);
  const nominee = join(id, "role-admin");
  const otherAdmin = join(id, "role-peer");
  join(id, "role-member");
  const feed = "/chat/community/messages";
  const reports = "/chat/reports";
  const post = async (cookie: string, body: string) => {
    const response = await request(cookie, feed, { body }, id, "POST");
    expect(response.status).toBe(201);
    return chatMessageSchema.parse(await response.json());
  };
  const submit = async (messageId: string, reason: string) => {
    const response = await request(regular, feed + "/" + messageId + "/reports", { reason, expectedMessageVersion: 1 }, id, "POST");
    expect(response.status).toBe(201);
    return chatReportReceiptSchema.parse(await response.json());
  };

  const first = await post(admin, "Message before appointment");
  const legacy = await submit(first.id, "Owner-only reason");
  expect((await request(owner, rolePath(nominee), { role: "admin", expectedAccessVersion: 0 }, id)).status).toBe(200);
  expect((await request(owner, rolePath(otherAdmin), { role: "admin", expectedAccessVersion: 0 }, id)).status).toBe(200);
  const message = await post(admin, "Message after appointment");
  const preview = await request(regular, feed + "/" + message.id + "/report-preview", undefined, id);
  expect(await preview.json()).toMatchObject({ audience: "moderators" });
  const staleAudience = await request(regular, feed + "/" + message.id + "/reports", {
    reason: "Wait until the recipient is known", expectedMessageVersion: 1, expectedAudience: "owners",
  }, id, "POST");
  expect(staleAudience.status).toBe(409);
  expect(await staleAudience.json()).toMatchObject({ code: "CHAT_REPORT_AUDIENCE_CHANGED" });
  const report = await submit(message.id, "For current reviewers");
  const reportPath = reports + "/" + report.id;
  expect((await request(owner, reportPath, undefined, id)).status).toBe(200);
  expect((await request(peer, reportPath, undefined, id)).status).toBe(200);
  expect((await request(admin, reportPath, undefined, id)).status).toBe(404);
  expect((await request(regular, reportPath, undefined, id)).status).toBe(404);
  expect((await request(peer, reports + "/" + legacy.id, undefined, id)).status).toBe(404);
  expect((await request(peer, reportPath, undefined, otherId)).status).toBe(404);
  expect(await (await request(admin, reports + "/summary", undefined, id)).json()).toEqual({ open: 0 });

  const ownerMessage = await post(owner, "A message from the only owner");
  expect(await (await request(regular, feed + "/" + ownerMessage.id + "/report-preview", undefined, id)).json())
    .toMatchObject({ audience: "unavailable" });
  expect((await request(peer, feed + "/" + message.id, { expectedVersion: 1, operationKey: randomUUID(), reason: "Moderation reason" }, id, "DELETE")).status).toBe(200);
  expect((await request(peer, reportPath + "/resolve", { expectedVersion: 1, outcome: "message-removed" }, id, "POST")).status).toBe(200);
  expect((await request(owner, rolePath(otherAdmin), { role: "member", expectedAccessVersion: 1 }, id)).status).toBe(200);
  expect((await request(peer, reportPath, undefined, id)).status).toBe(404);
});

it("lets an admin manage another member’s Meetup and mention everyone in Chat", async () => {
  const id = await createCommunity("Community activities", owner);
  const nominee = join(id, "role-admin");
  join(id, "role-member");
  expect((await request(owner, rolePath(nominee), { role: "admin", expectedAccessVersion: 0 }, id)).status).toBe(200);

  const schedule = {
    title: "Community coffee", localStart: "2040-01-15T15:00", planningZone: "UTC",
    utcOffsetMinutes: 0, durationMinutes: 60, mode: "in-person", location: "Community room",
  };
  const created = await request(regular, "/meetups", schedule, id, "POST");
  expect(created.status).toBe(201);
  const path = "/meetups/" + meetupWriteResultSchema.parse(await created.json()).id;
  const details = await request(admin, path, undefined, id);
  expect(details.status).toBe(200);
  const meetup = meetupDetailSchema.parse(await details.json());
  expect(meetup).toMatchObject({ canEdit: true, canCancel: true, canReschedule: false, canConfirm: false, declineReasons: null });
  expect((await request(admin, path, { ...schedule, localStart: "2040-01-15T16:00", expectedVersion: 1 }, id)).status).toBe(409);
  expect((await request(admin, path, { ...schedule, title: "Afternoon coffee", expectedVersion: 1 }, id)).status).toBe(200);
  expect((await request(admin, path + "/cancel", { expectedVersion: 2 }, id, "POST")).status).toBe(200);

  const announcement = { body: "Hello @everyone" };
  const posted = await request(admin, "/chat/community/messages", announcement, id, "POST");
  expect(posted.status).toBe(201);
  expect(chatMessageSchema.parse(await posted.json()).mentions).toMatchObject([{ memberId: null, displayName: "everyone" }]);
  expect((await request(regular, "/chat/community/messages", announcement, id, "POST")).status).toBe(400);
});
