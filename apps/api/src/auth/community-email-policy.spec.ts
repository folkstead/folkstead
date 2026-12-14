import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, it } from "vitest";
import { accountEligibleToJoin } from "#communities/api";
import { meetupDetailSchema, meetupWriteResultSchema } from "#contracts/meetup";
import { generatedInvitationSchema } from "#invitations/contracts";
import { memberDirectorySchema } from "#members/contracts";
import { placeholderEmail } from "#platform/api";
import { community, membership, user } from "#platform/api/schema";
import { addMember, createCommunity, createPerson } from "../testing/community-world.js";
import type { Person } from "../testing/community-world.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let owner: Person;
let member: Person;
let communityId: string;

beforeEach(async () => {
  app = await openTestApp();
  owner = await createPerson(app, "owner@example.test");
  member = await createPerson(app, "member@example.test");
  communityId = await createCommunity(app, owner, "First Garden", { meetups: "on" });
});

afterEach(async () => app?.close());

function useEmailFreeAccount() {
  const email = placeholderEmail(member.accountId);
  app.db.update(user).set({ email, emailFree: true, emailVerified: false }).where(eq(user.id, member.accountId)).run();
  return email;
}

function as(person: Person, path: string) {
  return app.request(path, { cookie: person.cookie });
}

it("keeps an admitted email-free session active without exposing the internal email", async () => {
  const placeholder = useEmailFreeAccount();
  const response = await as(member, "/api/session");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ id: member.accountId, email: null });
  const auth = await as(member, "/api/auth/get-session");
  expect(auth.status).toBe(200);
  const text = await auth.text();
  expect(text).not.toContain(placeholder);
  expect(JSON.parse(text)).toMatchObject({ user: { id: member.accountId, email: null } });
  expect((await app.request("/api/auth/sign-in/email", { json: { email: placeholder, password: "long-test-password" } })).status).toBe(401);
});

it("keeps unverified email signups, staged accounts and verified placeholders out of active access", async () => {
  addMember(app, communityId, member, "Pending Member");
  app.db.update(user).set({ emailVerified: false }).where(eq(user.id, member.accountId)).run();
  expect((await as(member, "/api/session")).status).toBe(401);
  useEmailFreeAccount();
  for (const values of [{ status: "staged" } as const, { status: "active", emailVerified: true } as const]) {
    app.db.update(user).set(values).where(eq(user.id, member.accountId)).run();
    expect((await as(member, "/api/session")).status).toBe(401);
    const response = await as(owner, `/api/communities/${communityId}/members`);
    expect(await response.text()).not.toContain("Pending Member");
  }
});

it("restricts policy changes to eligible owners and preserves existing access after tightening", async () => {
  const settings = app.communities();
  const optional = "no-email-required";
  const required = "verified-email-required";
  const readPolicy = () => app.db.select({ policy: community.emailPolicy }).from(community).where(eq(community.id, communityId)).get()?.policy;
  const eligible = (accountId: string) => accountEligibleToJoin(app.db, communityId, accountId);
  useEmailFreeAccount();
  const memberId = addMember(app, communityId, member, "Existing Member");

  expect(readPolicy()).toBe(required);
  expect(eligible(owner.accountId)?.email).toBe("owner@example.test");
  expect(eligible(member.accountId)).toBeUndefined();
  expect(() => settings.updateEmailPolicy(member.accountId, communityId, optional, required)).toThrow();
  settings.updateEmailPolicy(owner.accountId, communityId, optional, required);
  expect(eligible(member.accountId)).toEqual({ id: member.accountId, email: null });

  app.db.update(membership).set({ role: "admin" }).where(eq(membership.id, memberId)).run();
  expect(() => settings.updateEmailPolicy(member.accountId, communityId, optional, optional)).toThrow();
  app.db.update(membership).set({ role: "owner" }).where(eq(membership.id, memberId)).run();
  expect(() => settings.updateEmailPolicy(member.accountId, communityId, required, optional)).toThrow();
  expect(readPolicy()).toBe(optional);
  app.db.update(membership).set({ role: "member" }).where(eq(membership.id, memberId)).run();
  settings.updateEmailPolicy(owner.accountId, communityId, required, optional);
  expect(eligible(member.accountId)).toBeUndefined();
  expect((await as(member, `/api/communities/${communityId}/members`)).status).toBe(200);
});

it("rechecks the recipient after preview and preserves email binding when policy changes", async () => {
  const settings = app.communities();
  const optional = "no-email-required";
  const required = "verified-email-required";
  settings.updateEmailPolicy(owner.accountId, communityId, optional, required);
  const generate = (email: string) => app.request(`/api/communities/${communityId}/invitations/generate`, { cookie: owner.cookie, json: { email } });
  const issued = await generate("member@example.test");
  expect(issued.status).toBe(201);
  const link = generatedInvitationSchema.parse(await issued.json());
  const path = "/api" + new URL(link.url).pathname;
  const accept = () => app.request(path + "/accept", {
    cookie: member.cookie, json: { displayName: "New Member", guidelines: "Be kind", guidelinesAccepted: true },
  });
  expect((await as(member, path)).status).toBe(200);
  const placeholder = useEmailFreeAccount();
  expect((await generate(placeholder)).status).toBe(400);
  expect((await as(member, path)).status).toBe(404);
  settings.updateEmailPolicy(owner.accountId, communityId, required, optional);
  expect((await accept()).status).toBe(404);

  app.db.update(user).set({ email: "member@example.test", emailVerified: true, emailFree: false }).where(eq(user.id, member.accountId)).run();
  expect((await accept()).status).toBe(201);
  expect((await accept()).status).toBe(404);
});

it("admits an active email-free account through an unbound link under the current policy", async () => {
  const generate = () => app.invitations().generateUnbound(owner.accountId, communityId, { operationId: randomUUID() });
  expect(generate).toThrow(expect.objectContaining({ status: 409 }));
  app.communities().updateEmailPolicy(owner.accountId, communityId, "no-email-required", "verified-email-required");
  useEmailFreeAccount();
  const link = generate();
  if (!link.url) throw new Error("Expected a newly generated invitation URL");
  const path = "/api" + new URL(link.url).pathname;
  expect((await as(member, path)).status).toBe(200);
  const accept = () => app.request(path + "/accept", {
    cookie: member.cookie, json: { displayName: "New Member", guidelines: "Be kind", guidelinesAccepted: true },
  });

  app.communities().updateEmailPolicy(owner.accountId, communityId, "verified-email-required", "no-email-required");
  expect((await as(member, path)).status).toBe(404);
  expect((await accept()).status).toBe(404);

  app.communities().updateEmailPolicy(owner.accountId, communityId, "no-email-required", "verified-email-required");
  for (const status of ["staged", "suspended"] as const) {
    app.db.update(user).set({ status }).where(eq(user.id, member.accountId)).run();
    expect((await as(member, path)).status).toBe(401);
    expect((await accept()).status).toBe(401);
  }
  app.db.update(user).set({ status: "active" }).where(eq(user.id, member.accountId)).run();
  expect((await accept()).status).toBe(201);
  expect((await accept()).status).toBe(404);
});

it("includes an admitted email-free organizer and keeps memberships scoped to each community", async () => {
  const placeholder = useEmailFreeAccount();
  const otherCommunityId = await createCommunity(app, owner, "Second Garden");
  const memberId = addMember(app, communityId, member, "Local Organizer");
  const directory = await as(owner, `/api/communities/${communityId}/members`);
  const text = await directory.text();
  expect(text).not.toContain(placeholder);
  expect(text).not.toContain(member.accountId);
  expect(memberDirectorySchema.parse(JSON.parse(text)).members).toContainEqual(expect.objectContaining({
    membershipId: memberId, displayName: "Local Organizer",
  }));

  const path = `/api/communities/${communityId}/meetups`;
  const response = await app.request(path, {
    cookie: member.cookie, headers: { "idempotency-key": randomUUID() },
    json: {
      title: "Garden Walk", description: "", localStart: "2040-01-15T15:00", planningZone: "UTC",
      utcOffsetMinutes: 0, durationMinutes: 60, mode: "in-person", location: "Old gate",
    },
  });
  expect(response.status).toBe(201);
  const meetup = meetupWriteResultSchema.parse(await response.json());
  const detail = () => as(owner, `${path}/${meetup.id}`);
  expect(meetupDetailSchema.parse(await (await detail()).json()).organizerDisplayName).toBe("Local Organizer");

  const ownerMeetup = await app.request(path, {
    cookie: owner.cookie, headers: { "idempotency-key": randomUUID() },
    json: {
      title: "Seed Exchange", description: "", localStart: "2040-01-16T15:00", planningZone: "UTC",
      utcOffsetMinutes: 0, durationMinutes: 60, mode: "in-person", location: "Old gate",
    },
  });
  expect(ownerMeetup.status).toBe(201);
  const exchange = `${path}/${meetupWriteResultSchema.parse(await ownerMeetup.json()).id}`;
  const reply = await app.request(exchange + "/rsvp", {
    method: "PUT", cookie: member.cookie, headers: { "idempotency-key": randomUUID() },
    json: { answer: "yes", participationMode: "in-person", declineReason: null, proposalRevision: 1, expectedRsvpVersion: 0 },
  });
  expect(reply.status).toBe(200);
  const exchangeDetail = async () => meetupDetailSchema.parse(await (await as(owner, exchange)).json());
  expect((await exchangeDetail()).counts.yes).toBe(1);

  expect((await as(member, `/api/communities/${otherCommunityId}/members`)).status).toBe(404);
  const otherMemberId = addMember(app, otherCommunityId, member, "Other Profile");
  const memberships = await as(member, "/api/me/communities");
  expect(await memberships.json()).toEqual([
    expect.objectContaining({ id: communityId, membership: { displayName: "Local Organizer", role: "member" } }),
    expect.objectContaining({ id: otherCommunityId, membership: { displayName: "Other Profile", role: "member" } }),
  ]);

  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, otherMemberId)).run();
  expect((await as(member, `/api/communities/${otherCommunityId}/members`)).status).toBe(404);
  expect((await as(member, path)).status).toBe(200);
  const restored = await app.request(`/api/communities/${otherCommunityId}/members/${otherMemberId}/access`, {
    method: "PATCH", cookie: owner.cookie, json: { status: "active", expectedAccessVersion: 0 },
  });
  expect(restored.status).toBe(200);
  expect((await as(member, "/api/communities/second-garden")).status).toBe(200);
  app.db.update(user).set({ status: "suspended" }).where(eq(user.id, member.accountId)).run();
  expect((await as(member, path)).status).toBe(401);
  expect(meetupDetailSchema.parse(await (await detail()).json()).organizerDisplayName).toBeNull();
  expect((await exchangeDetail()).counts.yes).toBe(0);
});
