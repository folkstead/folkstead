import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { expect, it } from "vitest";
import { communitiesDashboardSchema, dashboardMeetupLimit } from "#communities/contracts";
import { directMessageBlocks } from "#direct-messages/api";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { meetupPageSchema } from "../../../../libs/contracts/src/meetup.js";
import { meetup, meetupRsvp } from "../db/schema.js";
import { membership, user } from "#platform/api/schema";
import { openTestApp } from "../testing/test-app.js";

const path = "/api/me/communities/dashboard";

it("returns private meetup priorities across active memberships, ordered before taking the limit", async () => {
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
      communityId: north.id, meetupId: id, memberId: northViewer, proposalRevision: 1, answer: "no" as const, version: 1,
    }))).run();

    async function dashboard(cookie = viewer) {
      const response = await app.request(path, { cookie });
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toMatch(/\bno-store\b/);
      return communitiesDashboardSchema.parse(await response.json());
    }
    const page = await dashboard();
    expect(page.hasCommunities).toBe(true);
    expect(page.upcoming.map(({ title }) => title)).toEqual(["East first", "North tie", "East tie", "Confirmed 4", "Confirmed 5", "Confirmed 6"]);
    expect(page.upcoming[1]).toMatchObject({
      id: tiedNorth.id, title: tiedNorth.title, startAt: "2040-01-15T10:03:00.000Z", communityName: north.name, communitySlug: north.slug,
      communityId: north.id, communityTheme: "grove", communityHasLogo: false, durationMinutes: 60, ownAnswer: "no", reply: { canRsvp: true },
    });
    expect(page.upcoming[0]?.reply).toBeUndefined();
    expect(page.upcoming[0]).toMatchObject({ communityId: east.id, communityTheme: "plum", communityHasLogo: true, communityLogoVersion: eastLogoVersion, ownAnswer: null, viewerIsOrganizer: true });
    expect(page.needsReply.map(({ title }) => title)).toEqual(["North plans", "East plans", "Proposal 4", "Proposal 5", "Proposal 6", "Proposal 7"]);
    expect([page.upcomingTotal, page.needsReplyTotal]).toEqual([6, 6]);
    expect(page.needsReply.every((row) => row.ownAnswer === null && row.viewerIsOrganizer === undefined)).toBe(true);
    expect(page.needsReply[0]).toMatchObject({ reply: {
      mode: "hybrid", proposalRevision: 1, replyVersion: 0, canRsvp: true, namesOn: true,
    } });
    expect(JSON.stringify(page)).not.toMatch(/declineReason|participationMode|ownAttendanceShown|Private address/);
    const northPage = meetupPageSchema.parse(await (await app.request(`/api/communities/${north.id}/meetups`, { cookie: viewer })).json());
    expect(northPage.items.map(({ id }) => id)).not.toContain(firstProposal.id);
    expect(await dashboard(outsider)).toEqual({ hasCommunities: false, upcoming: [], upcomingTotal: 0, needsReply: [], needsReplyTotal: 0, unreadAnnouncements: [], unreadCommunityChat: [] });
    expect((await app.request(path)).status).toBe(401);

    const detailPath = `/api/communities/${north.id}/meetups/${firstProposal.id}`;
    const headers = () => ({ "idempotency-key": randomUUID() });
    expect((await app.request(detailPath + "/rsvp", {
      cookie: viewer, method: "PUT", headers: headers(),
      json: { proposalRevision: 1, expectedRsvpVersion: 0, answer: "no", participationMode: null, declineReason: null },
    })).status).toBe(200);
    expect((await dashboard()).needsReply.map(({ id }) => id)).not.toContain(firstProposal.id);
    const check = detailPath + "/dashboard-reply/" + page.needsReply[0]?.reply?.claim;
    const otherSession = await app.signIn(viewerEmail);
    expect((await app.request(check, { cookie: otherSession })).status).toBe(404);
    expect((await app.request(check, { cookie: otherSession, method: "PUT", headers: headers(),
      json: { proposalRevision: 1, expectedRsvpVersion: 1, answer: null, participationMode: null, declineReason: null },
    })).status).toBe(404);
    expect(await (await app.request(check, { cookie: viewer })).json()).toMatchObject({
      row: { id: firstProposal.id, reply: { replyVersion: 1 } }, ownRsvp: { answer: "no", version: 1 }, ownAttendanceShown: true,
    });
    expect((await app.request(check, { cookie: owner })).status).toBe(404);
    expect((await app.request(detailPath, {
      cookie: owner, method: "PATCH", headers: headers(),
      json: { title: firstProposal.title, localStart: "2040-01-15T10:01", planningZone: "UTC", utcOffsetMinutes: 0,
        durationMinutes: 90, mode: "hybrid", location: firstProposal.location, meetingUrl: firstProposal.meetingUrl, expectedVersion: 1 },
    })).status).toBe(200);
    expect((await dashboard()).needsReply[0]?.id).toBe(firstProposal.id);

    app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, northViewer)).run();
    expect((await app.request(check, { cookie: viewer })).status).toBe(404);
    const revoked = await dashboard();
    expect(revoked.upcoming.map(({ title }) => title)).toEqual(["East first", "East tie"]);
    expect(revoked.needsReply.map(({ title }) => title)).toEqual(["East plans"]);
    expect([revoked.upcomingTotal, revoked.needsReplyTotal]).toEqual([2, 1]);
    expect((await app.request(detailPath, { cookie: viewer })).status).toBe(404);
    app.db.update(user).set({ status: "suspended" }).where(eq(user.id, account.id)).run();
    expect((await app.request(path, { cookie: viewer })).status).toBe(401);
  } finally {
    await app.close();
  }
});

it("leaves out organizers on either side of a block, in that community only, and totals exactly what the lists would show", async () => {
  const app = await openTestApp();
  try {
    const accountOf = (email: string) => {
      const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, email)).get();
      if (!account) throw new Error("Missing dashboard fixture account");
      return account.id;
    };
    const emails = { owner: "blocks-owner@example.test", viewer: "blocks-viewer@example.test", organizer: "blocks-organizer@example.test" };
    const cookies = new Map<keyof typeof emails, string>();
    for (const person of ["owner", "viewer", "organizer"] as const) {
      await app.register(emails[person]);
      cookies.set(person, await app.signIn(emails[person]));
    }
    const cookieOf = (person: keyof typeof emails) => cookies.get(person) ?? "";
    async function createCommunity(name: string) {
      const response = await app.request("/api/communities", {
        cookie: cookieOf("owner"), headers: { "idempotency-key": randomUUID() },
        json: { name, purpose: "Make plans", guidelines: "Be kind", displayName: "Owner", theme: "grove" },
      });
      expect(response.status).toBe(201);
      const { id } = communitySchema.parse(await response.json());
      const ownerMember = app.db.select({ id: membership.id }).from(membership).where(eq(membership.communityId, id)).get();
      if (!ownerMember) throw new Error("Missing dashboard fixture owner");
      const join = (person: "viewer" | "organizer") => {
        const memberId = randomUUID();
        app.db.insert(membership).values({ id: memberId, communityId: id, accountId: accountOf(emails[person]), displayName: person, role: "member", createdAt: new Date() }).run();
        return memberId;
      };
      return { id, name, owner: ownerMember.id, viewer: join("viewer"), organizer: join("organizer") };
    }
    const north = await createCommunity("Blocks north");
    const east = await createCommunity("Blocks east");
    type Group = typeof north;
    const base = Date.parse("2040-01-15T10:00:00Z");
    let offset = 0;
    function plan(group: Group, by: "owner" | "viewer" | "organizer", status: "proposed" | "confirmed", count = 1) {
      for (let index = 0; index < count; index += 1) {
        offset += 1;
        app.db.insert(meetup).values({
          id: randomUUID(), organizerId: group[by], title: `${group.name} ${by} ${status} ${offset}`, status, communityId: group.id,
          createOperationKey: randomUUID(), createFingerprint: randomUUID(), description: "Private description",
          startAt: new Date(base + offset * 60_000), planningZone: "UTC", durationMinutes: 90,
          mode: "in-person", location: "Private address", meetingUrl: "", createdAt: new Date(), updatedAt: new Date(),
        }).run();
      }
    }
    // The organizer's come first, so a filter that ran after the limit would leave the lists short.
    for (const status of ["confirmed", "proposed"] as const) {
      plan(north, "organizer", status, 3);
      plan(east, "organizer", status, 2);
      plan(north, "viewer", status, 1);
      plan(north, "owner", status, dashboardMeetupLimit - 1);
      plan(east, "owner", status, 2);
    }
    async function dashboard(person: keyof typeof emails = "viewer") {
      const response = await app.request(path, { cookie: cookieOf(person) });
      expect(response.status).toBe(200);
      const raw = await response.text();
      const page = communitiesDashboardSchema.parse(JSON.parse(raw));
      return { raw, page, totals: [page.upcomingTotal, page.needsReplyTotal] };
    }
    const block = (group: Group, blocker: "viewer" | "organizer", blocked: boolean) => {
      app.db.transaction((tx) => directMessageBlocks.setBlocked?.(tx, {
        communityId: group.id, blockerId: group[blocker], blockedId: group[blocker === "viewer" ? "organizer" : "viewer"], blocked,
      }));
    };
    const ofOrganizer = (group: Group) => new RegExp(`${group.name} organizer`);

    const open = await dashboard();
    // 3 + 2 + 1 + 19 + 2 confirmed; the viewer's own proposal does not ask the viewer.
    expect(open.totals).toEqual([27, 26]);
    expect([open.page.upcoming.length, open.page.needsReply.length]).toEqual([dashboardMeetupLimit, dashboardMeetupLimit]);
    expect(open.page.upcoming[0]?.durationMinutes).toBe(90);
    expect(open.raw).toMatch(ofOrganizer(north));

    const first = open.page.needsReply[0];
    const scoped = `/api/communities/${north.id}/meetups/${first?.id}/dashboard-reply/${first?.reply?.claim}`;
    expect((await app.request(scoped, { cookie: cookieOf("viewer") })).status).toBe(200);
    for (const blocker of ["viewer", "organizer"] as const) {
      block(north, blocker, true);
      const blocked = await dashboard();
      expect((await app.request(scoped, { cookie: cookieOf("viewer") })).status).toBe(404);
      expect((await app.request(scoped, {
        cookie: cookieOf("viewer"), method: "PUT", headers: { "idempotency-key": randomUUID() },
        json: { proposalRevision: 1, expectedRsvpVersion: 0, answer: "no", participationMode: null, declineReason: null },
      })).status).toBe(404);
      expect(blocked.totals, blocker).toEqual([24, 23]);
      // The lists fill up again from what is left, and the other community is untouched.
      expect([blocked.page.upcoming.length, blocked.page.needsReply.length], blocker).toEqual([dashboardMeetupLimit, dashboardMeetupLimit]);
      expect(blocked.raw, blocker).not.toMatch(ofOrganizer(north));
      expect(blocked.page.upcoming.filter(({ title }) => ofOrganizer(east).test(title)), blocker).toHaveLength(2);
      expect(blocked.page.needsReply.filter(({ title }) => ofOrganizer(east).test(title)), blocker).toHaveLength(2);
      // The other side of the same block loses the viewer's, and a bystander loses nothing.
      expect((await dashboard("organizer")).raw, blocker).not.toMatch(/Blocks north viewer/);
      expect((await dashboard("owner")).totals, blocker).toEqual([27, 6]);
      block(north, blocker, false);
      expect((await dashboard()).raw, blocker).toBe(open.raw);
    }

    // Leaving or being suspended takes a community's rows and its part of the totals together.
    for (const status of ["suspended", "revoked"] as const) {
      app.db.update(membership).set({ status }).where(eq(membership.id, north.viewer)).run();
      const without = await dashboard();
      expect(without.totals, status).toEqual([4, 4]);
      expect(without.raw, status).not.toContain("Blocks north");
    }
  } finally {
    await app.close();
  }
});
