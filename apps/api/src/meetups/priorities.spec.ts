import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { meetupPrioritiesSchema } from "../../../../libs/contracts/src/meetup.js";
import { meetup, meetupRsvp } from "../db/schema.js";
import { membership, user } from "#platform/api/schema";
import { openTestApp } from "../testing/test-app.js";

it("returns scoped meetup priorities with stable ordering and reply eligibility", async () => {
  const app = await openTestApp();
  try {
    const ownerEmail = "priorities-owner@example.test";
    const viewerEmail = "priorities-viewer@example.test";
    await app.register(ownerEmail);
    await app.register(viewerEmail);
    const owner = await app.signIn(ownerEmail);
    const viewer = await app.signIn(viewerEmail);
    const viewerAccount = app.db.select({ id: user.id }).from(user).where(eq(user.email, viewerEmail)).get();
    if (!viewerAccount) throw new Error("Missing priorities fixture account");

    const response = await app.request("/api/communities", {
      cookie: owner, headers: { "idempotency-key": randomUUID() },
      json: { name: "Priorities group", purpose: "Make plans", guidelines: "Be kind", displayName: "Owner", theme: "grove" },
    });
    expect(response.status).toBe(201);
    const community = communitySchema.parse(await response.json());
    const foreignResponse = await app.request("/api/communities", {
      cookie: owner, headers: { "idempotency-key": randomUUID() },
      json: { name: "Foreign priorities group", purpose: "Other plans", guidelines: "Be kind", displayName: "Owner", theme: "grove" },
    });
    expect(foreignResponse.status).toBe(201);
    const foreign = communitySchema.parse(await foreignResponse.json());
    const viewerMembershipId = randomUUID();
    app.db.insert(membership).values({
      id: viewerMembershipId, communityId: community.id, accountId: viewerAccount.id,
      displayName: "Viewer", role: "member", createdAt: new Date(),
    }).run();
    const ownerMembership = app.db.select({ id: membership.id }).from(membership)
      .where(and(eq(membership.communityId, community.id), eq(membership.role, "owner"))).get();
    const foreignMembership = app.db.select({ id: membership.id }).from(membership)
      .where(eq(membership.communityId, foreign.id)).get();
    if (!ownerMembership || !foreignMembership) throw new Error("Missing priorities fixture membership");
    const ownerMembershipId = ownerMembership.id;
    const foreignMembershipId = foreignMembership.id;

    const base = Date.parse("2040-01-15T10:00:00Z");
    function seed(title: string, offset: number, status: "proposed" | "confirmed" | "cancelled", id = randomUUID()) {
      return {
        id, organizerId: ownerMembershipId, title, status, communityId: community.id,
        createOperationKey: randomUUID(), createFingerprint: title, description: "Private", startAt: new Date(base + offset * 60_000),
        planningZone: "UTC", durationMinutes: 60, mode: "hybrid" as const, location: "Private", meetingUrl: "https://example.test/meet",
        createdAt: new Date(), updatedAt: new Date(),
      };
    }
    const confirmed = seed("Later confirmed", 10, "confirmed");
    const earliestConfirmed = seed("Earliest confirmed", 2, "confirmed");
    const proposals = [1, 3, 4, 5].map((offset) => seed(`Proposal ${offset}`, offset, "proposed"));
    const answered = seed("Already answered", 0, "proposed");
    const cancelled = seed("Cancelled", 6, "cancelled");
    app.db.insert(meetup).values([confirmed, earliestConfirmed, ...proposals, answered, cancelled]).run();
    app.db.insert(meetup).values({
      ...confirmed, id: randomUUID(), communityId: foreign.id, organizerId: foreignMembershipId, title: "Foreign confirmed",
      startAt: new Date(base - 60_000), createOperationKey: randomUUID(), createFingerprint: "Foreign confirmed",
    }).run();
    app.db.insert(meetupRsvp).values({
      communityId: community.id, meetupId: answered.id, memberId: viewerMembershipId,
      proposalRevision: 1, answer: "no", version: 1, shareAttendance: false,
    }).run();

    const priorities = async (cookie = viewer) => {
      const result = await app.request(`/api/communities/${community.id}/meetups/priorities`, { cookie });
      expect(result.status).toBe(200);
      expect(result.headers.get("cache-control")).toMatch(/\bno-store\b/);
      return meetupPrioritiesSchema.parse(await result.json());
    };
    expect(await priorities()).toEqual({
      nextConfirmed: { id: earliestConfirmed.id, title: "Earliest confirmed", startAt: "2040-01-15T10:02:00.000Z" },
      needsReply: [1, 3, 4].map((offset) => ({
        id: proposals.find((row) => row.title === `Proposal ${offset}`)?.id,
        title: `Proposal ${offset}`,
        startAt: `2040-01-15T10:0${offset}:00.000Z`,
      })),
      changeNotices: [],
    });
    app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, viewerMembershipId)).run();
    expect((await app.request(`/api/communities/${community.id}/meetups/priorities`, { cookie: viewer })).status).toBe(404);
    app.db.update(membership).set({ status: "active" }).where(eq(membership.id, viewerMembershipId)).run();
    app.db.update(user).set({ status: "suspended" }).where(eq(user.id, viewerAccount.id)).run();
    expect((await app.request(`/api/communities/${community.id}/meetups/priorities`, { cookie: viewer })).status).toBe(401);
  } finally {
    await app.close();
  }
});
