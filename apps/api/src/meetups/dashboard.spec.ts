import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { expect, it } from "vitest";
import { communitiesDashboardSchema } from "../../../../libs/contracts/src/communities-dashboard.js";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { meetupPageSchema } from "../../../../libs/contracts/src/meetup.js";
import { meetup, meetupRsvp } from "../db/schema.js";
import { membership, user } from "#platform/api/schema";
import { openTestApp } from "../testing/test-app.js";

const path = "/api/me/communities/dashboard";

it("returns private meetup priorities across active memberships, ordered before taking five per section", async () => {
  const app = await openTestApp();
  try {
    const ownerEmail = "dashboard-owner@example.test";
    const viewerEmail = "dashboard-viewer@example.test";
    const outsiderEmail = "dashboard-outsider@example.test";
    for (const email of [ownerEmail, viewerEmail, outsiderEmail]) await app.register(email);
    const owner = await app.signIn(ownerEmail);
    const viewer = await app.signIn(viewerEmail);
    const outsider = await app.signIn(outsiderEmail);
    const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, viewerEmail)).get();
    if (!account) throw new Error("Missing dashboard fixture account");

    async function createCommunity(name: string, cookie: string, theme = "grove") {
      const response = await app.request("/api/communities", {
        cookie, headers: { "idempotency-key": randomUUID() },
        json: { name, purpose: "Make plans", guidelines: "Be kind", displayName: "Organizer", theme },
      });
      expect(response.status).toBe(201);
      return communitySchema.parse(await response.json());
    }
    const north = await createCommunity("North dashboard group", owner);
    const east = await createCommunity("East dashboard group", viewer, "plum");
    const logoResponse = await app.request(`/api/communities/${east.id}/logo`, {
      method: "PUT", cookie: viewer, headers: { "content-type": "image/png" },
      body: new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: "blue" } }).png().toBuffer()),
    });
    expect(logoResponse.status).toBe(204);
    const eastLogoVersion = communitySchema.parse(await (await app.request(`/api/communities/${east.slug}`, { cookie: viewer })).json()).logoVersion;
    expect(eastLogoVersion).toMatch(/^[a-f0-9]{16}$/);
    const foreign = await createCommunity("Private dashboard group", owner);
    const organizers = new Map(app.db.select({ id: membership.id, communityId: membership.communityId }).from(membership).all()
      .map(({ id, communityId }) => [communityId, id]));
    const northViewer = randomUUID();
    const eastOrganizer = app.db.select({ id: user.id }).from(user).where(eq(user.email, ownerEmail)).get();
    if (!eastOrganizer) throw new Error("Missing dashboard fixture organizer");
    const eastOrganizerId = randomUUID();
    app.db.insert(membership).values([
      { id: northViewer, communityId: north.id, accountId: account.id, displayName: "North viewer", role: "member", createdAt: new Date() },
      { id: eastOrganizerId, communityId: east.id, accountId: eastOrganizer.id, displayName: "East organizer", role: "member", createdAt: new Date() },
    ]).run();
    expect((await app.request(`/api/communities/${foreign.id}/invitations/generate`, {
      cookie: owner, json: { email: viewerEmail },
    })).status).toBe(201);

    const base = Date.parse("2040-01-15T10:00:00Z");
    function seed(source: typeof north, title: string, offset: number, status: "proposed" | "confirmed" | "cancelled", organizerId = organizers.get(source.id), id = randomUUID()) {
      if (!organizerId) throw new Error("Missing dashboard fixture membership");
      return {
        id, organizerId, title, status, communityId: source.id, createOperationKey: randomUUID(), createFingerprint: title,
        description: "Private description", startAt: new Date(base + offset * 60_000), planningZone: "UTC", durationMinutes: 60,
        mode: "hybrid" as const, location: "Private address", meetingUrl: "https://example.test/private",
        createdAt: new Date(), updatedAt: new Date(),
      };
    }
    const older = Array.from({ length: 22 }, (_, index) => seed(north, "Earlier proposal " + index, index - 60, "proposed"));
    const firstProposal = seed(north, "North plans", 1, "proposed");
    const eastProposal = seed(east, "East plans", 2, "proposed", eastOrganizerId);
    const firstConfirmed = seed(east, "East first", 1, "confirmed");
    const tiedNorth = seed(north, "North tie", 3, "confirmed", undefined, "00000000-0000-4000-8000-000000000001");
    const tiedEast = seed(east, "East tie", 3, "confirmed", undefined, "00000000-0000-4000-8000-000000000002");
    const lateConfirmed = [4, 5, 6].map((offset) => seed(north, "Confirmed " + offset, offset, "confirmed"));
    const lateProposals = [4, 5, 6, 7].map((offset) => seed(north, "Proposal " + offset, offset, "proposed"));
    app.db.insert(meetup).values([
      ...older, firstProposal, eastProposal, firstConfirmed, tiedNorth, tiedEast, ...lateConfirmed, ...lateProposals,
      { ...seed(north, "Ongoing meetup", 0, "confirmed"), startAt: new Date(Date.now() - 60_000) },
      { ...seed(north, "Past proposal", 0, "proposed"), startAt: new Date(Date.now() - 120 * 60_000) },
      seed(north, "Own proposal", -61, "proposed", northViewer), seed(north, "Cancelled meetup", -62, "cancelled"),
      seed(foreign, "Private confirmed", -63, "confirmed"), seed(foreign, "Private proposal", -64, "proposed"),
    ]).run();
    app.db.insert(meetupRsvp).values([...older, tiedNorth].map(({ id }) => ({
      communityId: north.id, meetupId: id, memberId: northViewer, proposalRevision: 1, answer: "no" as const, version: 1, shareAttendance: false,
    }))).run();

    async function dashboard(cookie = viewer) {
      const response = await app.request(path, { cookie });
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toMatch(/\bno-store\b/);
      return communitiesDashboardSchema.parse(await response.json());
    }
    const page = await dashboard();
    expect(page.hasCommunities).toBe(true);
    expect(page.upcoming.map(({ title }) => title)).toEqual(["East first", "North tie", "East tie", "Confirmed 4", "Confirmed 5"]);
    expect(page.upcoming[1]).toEqual({
      id: tiedNorth.id, title: tiedNorth.title, startAt: "2040-01-15T10:03:00.000Z", communityName: north.name, communitySlug: north.slug,
      communityId: north.id, communityTheme: "grove", communityHasLogo: false,
    });
    expect(page.upcoming[0]).toMatchObject({ communityId: east.id, communityTheme: "plum", communityHasLogo: true, communityLogoVersion: eastLogoVersion });
    expect(page.needsReply.map(({ title }) => title)).toEqual(["North plans", "East plans", "Proposal 4", "Proposal 5", "Proposal 6"]);
    const northPage = meetupPageSchema.parse(await (await app.request(`/api/communities/${north.id}/meetups`, { cookie: viewer })).json());
    expect(northPage.items.map(({ id }) => id)).not.toContain(firstProposal.id);
    expect(await dashboard(outsider)).toEqual({ hasCommunities: false, upcoming: [], needsReply: [] });
    expect((await app.request(path)).status).toBe(401);

    const detailPath = `/api/communities/${north.id}/meetups/${firstProposal.id}`;
    const headers = () => ({ "idempotency-key": randomUUID() });
    expect((await app.request(detailPath + "/rsvp", {
      cookie: viewer, method: "PUT", headers: headers(),
      json: { proposalRevision: 1, expectedRsvpVersion: 0, answer: "no", participationMode: null, shareAttendance: false },
    })).status).toBe(200);
    expect((await dashboard()).needsReply.map(({ id }) => id)).not.toContain(firstProposal.id);
    expect((await app.request(detailPath, {
      cookie: owner, method: "PATCH", headers: headers(),
      json: { title: firstProposal.title, localStart: "2040-01-15T10:01", planningZone: "UTC", utcOffsetMinutes: 0,
        durationMinutes: 90, mode: "hybrid", location: firstProposal.location, meetingUrl: firstProposal.meetingUrl, expectedVersion: 1 },
    })).status).toBe(200);
    expect((await dashboard()).needsReply[0]?.id).toBe(firstProposal.id);

    app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, northViewer)).run();
    const revoked = await dashboard();
    expect(revoked.upcoming.map(({ title }) => title)).toEqual(["East first", "East tie"]);
    expect(revoked.needsReply.map(({ title }) => title)).toEqual(["East plans"]);
    expect((await app.request(detailPath, { cookie: viewer })).status).toBe(404);
    app.db.update(user).set({ status: "suspended" }).where(eq(user.id, account.id)).run();
    expect((await app.request(path, { cookie: viewer })).status).toBe(401);
  } finally {
    await app.close();
  }
});
