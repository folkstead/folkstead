import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { chatUnreadSummarySchema } from "#chat/contracts";
import { chatMessageSchema } from "#contracts/chat";
import { communityUnreadTotalsSchema } from "#communities/contracts";
import { openFeatureTestApp } from "#platform/api-testing";
import { community, membership } from "#platform/api/schema";
import { chatTestModules } from "./chat-test-modules.js";
import { chatReadPosition } from "./schema.js";

it("totals unread Announcements and Chat per active community with the same rules as the unread summary", async () => {
  const app = await openFeatureTestApp(chatTestModules);
  try {
    const ownerEmail = "totals-owner@example.test";
    const viewerEmail = "totals-viewer@example.test";
    const ownerId = app.register(ownerEmail);
    const account = { id: app.register(viewerEmail) };
    const owner = app.signIn(ownerEmail);
    const viewer = app.signIn(viewerEmail);

    function createCommunity(name: string, accountId: string) {
      const id = app.createCommunity(accountId, name, "Owner");
      // The feature test app gives each community the slug "community-<id>"; the totals name it by slug.
      const row = app.db.select({ slug: community.slug }).from(community).where(eq(community.id, id)).get();
      if (!row) throw new Error("Missing community " + name);
      return { id, slug: row.slug };
    }
    const west = createCommunity("west group", ownerId);
    const east = createCommunity("East group", ownerId);
    const quiet = createCommunity("Quiet group", ownerId);
    const floored = createCommunity("Floored group", ownerId);
    const own = createCommunity("Own group", account.id);
    const hidden = createCommunity("Hidden group", ownerId);
    const westMembershipId = randomUUID();
    const flooredMembershipId = randomUUID();
    app.db.insert(membership).values([
      { id: westMembershipId, communityId: west.id },
      { id: randomUUID(), communityId: east.id },
      { id: randomUUID(), communityId: quiet.id },
      { id: flooredMembershipId, communityId: floored.id },
    ].map((entry) => ({ ...entry, accountId: account.id, displayName: "Viewer", role: "member" as const, createdAt: new Date() }))).run();

    const feedPath = (communityId: string, feed: string) => `/api/communities/${communityId}/chat/${feed}`;
    async function send(communityId: string, cookie: string, feed: string) {
      const response = await app.request(feedPath(communityId, feed) + "/messages", {
        cookie, headers: { "idempotency-key": randomUUID() }, json: { body: "Private feed text" },
      });
      expect(response.status).toBe(201);
      return chatMessageSchema.parse(await response.json());
    }
    async function totals(cookie = viewer) {
      const response = await app.request("/api/me/communities/unread", { cookie });
      expect(response.status).toBe(200);
      return communityUnreadTotalsSchema.parse(await response.json());
    }
    async function summaryTotal(communityId: string) {
      const response = await app.request(`/api/communities/${communityId}/chat/unread`, { cookie: viewer });
      expect(response.status).toBe(200);
      const summary = chatUnreadSummarySchema.parse(await response.json());
      return summary.announcements + summary.community;
    }

    await send(west.id, owner, "announcements");
    await send(west.id, owner, "community");
    await send(west.id, owner, "community");
    await send(east.id, owner, "announcements");
    const removed = await send(quiet.id, owner, "announcements");
    await send(quiet.id, owner, "community");
    await send(own.id, viewer, "announcements");
    await send(own.id, viewer, "community");
    await send(hidden.id, owner, "announcements");
    const oldFloored = await send(floored.id, owner, "community");
    await send(floored.id, owner, "community");
    expect((await app.request(feedPath(quiet.id, "announcements") + `/messages/${removed.id}`, {
      cookie: owner, method: "DELETE", json: { expectedVersion: 1, operationKey: randomUUID() },
    })).status).toBe(200);
    app.db.insert(chatReadPosition).values({
      communityId: floored.id, feed: "community", memberId: flooredMembershipId, sequence: 0, historyFloor: oldFloored.sequence, updatedAt: new Date(),
    }).run();
    expect((await app.request(feedPath(quiet.id, "community") + "/read", {
      cookie: viewer, method: "PUT", json: { sequence: 1 },
    })).status).toBe(200);

    const positions = app.db.select().from(chatReadPosition).all();
    const expected = [
      { communitySlug: east.slug, unread: 1 },
      { communitySlug: floored.slug, unread: 1 },
      { communitySlug: west.slug, unread: 3 },
    ];
    expect(await totals()).toEqual(expected);
    for (const entry of expected) {
      const target = [west, east, floored].find((item) => item.slug === entry.communitySlug);
      if (!target) throw new Error("Unknown community");
      expect(await summaryTotal(target.id)).toBe(entry.unread);
    }
    expect(await summaryTotal(quiet.id)).toBe(0);
    expect(await summaryTotal(own.id)).toBe(0);
    expect(await totals()).toEqual(expected);
    expect(app.db.select().from(chatReadPosition).all()).toEqual(positions);

    // The owner wrote every message in their communities and is not a member of the viewer's own group.
    expect(await totals(owner)).toEqual([]);

    expect((await app.request("/api/me/communities/unread")).status).toBe(401);

    app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, westMembershipId)).run();
    expect(await totals()).toEqual(expected.filter((entry) => entry.communitySlug !== west.slug));
  } finally {
    await app.close();
  }
});
