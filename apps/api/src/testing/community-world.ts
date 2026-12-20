import { currentTermsVersion } from "#contracts/legal";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import type { FeatureId, FeatureSwitches } from "#contracts/features";
import { directBlock, directConversation } from "#direct-messages/api";
import { memberDirectorySchema } from "#members/contracts";
import { community, membership, user } from "#platform/api/schema";
import { sharedMemberProfileSchema } from "#profile-dates/contracts";
import { accountUsualTimes, availableToCall } from "#usual-times/api";
import type { TestApp } from "./test-app.js";

/** Monday 13:00 UTC: inside the "Monday afternoon" cell in UTC. Tests that need a badge showing fake the clock to this. */
export const mondayAfternoon = new Date("2026-12-14T13:00:00Z");

export interface Person { accountId: string; cookie: string }

/** A verified account that is signed in. */
export async function createPerson(app: TestApp, email: string): Promise<Person> {
  await app.register(email);
  const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, email)).get();
  if (!account) throw new Error("Missing fixture account");
  return { accountId: account.id, cookie: await app.signIn(email) };
}

/** A verified account made directly in the database, with no session: for the many members a test only needs to exist. */
export function insertAccount(app: TestApp, email: string): string {
  const id = randomUUID();
  const now = new Date();
  app.db.insert(user).values({ id, name: "Platform identity", email, termsVersion: currentTermsVersion, termsAcceptedAt: now, emailVerified: true, createdAt: now, updatedAt: now }).run();
  return id;
}

export function setSwitches(app: TestApp, communityId: string, switches: FeatureSwitches) {
  app.db.update(community).set({ featureSwitches: JSON.stringify(switches) }).where(eq(community.id, communityId)).run();
}

/** What staff decided for the community: a feature they made unavailable reads as off whatever the owner chose. */
export function setAvailability(app: TestApp, communityId: string, availability: Partial<Record<FeatureId, "available" | "unavailable">>) {
  app.db.update(community).set({ featureAvailability: JSON.stringify(availability) }).where(eq(community.id, communityId)).run();
}

/** Creates a community through the API, owned by `owner`, and stores `switches` as its feature choices. */
export async function createCommunity(app: TestApp, owner: Person, name: string, switches: FeatureSwitches = {}) {
  const response = await app.request("/api/communities", {
    cookie: owner.cookie, headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Make plans", guidelines: "Be kind", displayName: "Organizer", theme: "grove" },
  });
  expect(response.status).toBe(201);
  const { id } = communitySchema.parse(await response.json());
  setSwitches(app, id, switches);
  return id;
}

/** Adds the account to the community as an active member, and returns the membership id. */
export function addMember(app: TestApp, communityId: string, person: Person, displayName: string) {
  const id = randomUUID();
  app.db.insert(membership).values({ id, communityId, accountId: person.accountId, displayName, role: "member", createdAt: new Date() }).run();
  return id;
}

export function setStatus(app: TestApp, membershipId: string, status: "active" | "suspended") {
  app.db.update(membership).set({ status }).where(eq(membership.id, membershipId)).run();
}

/** Gives the account a Monday-afternoon grid in UTC (if it has none) and opts the membership in to Available to call. */
export function optInToCall(app: TestApp, communityId: string, membershipId: string, accountId: string) {
  app.db.insert(accountUsualTimes).values({ accountId, slots: JSON.stringify([{ day: "mon", part: "afternoon" }]), timeZone: "UTC", checkedAt: new Date() }).onConflictDoNothing().run();
  app.db.insert(availableToCall).values({ communityId, membershipId, createdAt: new Date() }).run();
}

export function optedIn(app: TestApp, communityId: string, membershipId: string) {
  return app.db.select().from(availableToCall).where(eq(availableToCall.membershipId, membershipId)).all().some((row) => row.communityId === communityId);
}

/** A block set by `blocker` on the direct conversation the two members share. */
export function blockBetween(app: TestApp, communityId: string, first: string, second: string, blocker: string) {
  const [low, high] = first < second ? [first, second] : [second, first];
  const id = randomUUID();
  app.db.insert(directConversation).values({
    id, communityId, lowMemberId: low, highMemberId: high, createdById: low, createOperationKey: id, createFingerprint: id, createdAt: new Date(), lastActivityAt: new Date(),
  }).run();
  app.db.insert(directBlock).values({ communityId, conversationId: id, blockerId: blocker, createdAt: new Date() }).run();
}

/** The badge features shown for each member of a list the viewer reads, by membership id. */
export async function directoryBadges(app: TestApp, communityId: string, viewer: Person, path = "/members") {
  const response = await app.request("/api/communities/" + communityId + path, { cookie: viewer.cookie });
  expect(response.status).toBe(200);
  return new Map(memberDirectorySchema.parse(await response.json()).members.map((entry) => [entry.membershipId, entry.badges.map(({ feature }) => feature)]));
}

/** The badge features on a member's shared profile; null when the profile does not open. */
export async function profileBadges(app: TestApp, communityId: string, viewer: Person, subjectId: string) {
  const response = await app.request("/api/communities/" + communityId + "/members/" + subjectId + "/profile", { cookie: viewer.cookie });
  if (response.status !== 200) return null;
  return sharedMemberProfileSchema.parse(await response.json()).badges.map(({ feature }) => feature);
}
