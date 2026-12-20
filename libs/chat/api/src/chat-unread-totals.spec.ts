import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { chatUnreadSummarySchema } from "#chat/contracts";
import { chatMessageSchema } from "#contracts/chat";
import { communitiesOverviewSchema } from "#communities/contracts";
import { openFeatureTestApp } from "#platform/api-testing";
import { membership } from "#platform/api/schema";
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

    const west = app.createCommunity(ownerId, "west group", "Owner");
    const east = app.createCommunity(ownerId, "East group", "Owner");
    const quiet = app.createCommunity(ownerId, "Quiet group", "Owner");
    const floored = app.createCommunity(ownerId, "Floored group", "Owner");
    const own = app.createCommunity(account.id, "Own group", "Owner");
    const hidden = app.createCommunity(ownerId, "Hidden group", "Owner");
    const westMembershipId = randomUUID();
    const flooredMembershipId = randomUUID();
    app.db.insert(membership).values([
      { id: westMembershipId, communityId: west },
      { id: randomUUID(), communityId: east },
      { id: randomUUID(), communityId: quiet },
      { id: flooredMembershipId, communityId: floored },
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
      const response = await app.request("/api/me/communities/overview", { cookie });
      expect(response.status).toBe(200);
      return communitiesOverviewSchema.parse(await response.json())
        .map(({ communityId, unread }) => ({ communityId, unread }));
    }
    async function summaryTotal(communityId: string) {
      const response = await app.request(`/api/communities/${communityId}/chat/unread`, { cookie: viewer });
      expect(response.status).toBe(200);
      const summary = chatUnreadSummarySchema.parse(await response.json());
      return summary.announcements + summary.community;
    }

    await send(west, owner, "announcements");
    await send(west, owner, "community");
    await send(west, owner, "community");
    await send(east, owner, "announcements");
    const removed = await send(quiet, owner, "announcements");
    await send(quiet, owner, "community");
    await send(own, viewer, "announcements");
    await send(own, viewer, "community");
    await send(hidden, owner, "announcements");
    const oldFloored = await send(floored, owner, "community");
    await send(floored, owner, "community");
    expect((await app.request(feedPath(quiet, "announcements") + `/messages/${removed.id}`, {
      cookie: owner, method: "DELETE", json: { expectedVersion: 1, operationKey: randomUUID() },
    })).status).toBe(200);
    app.db.insert(chatReadPosition).values({
      communityId: floored, feed: "community", memberId: flooredMembershipId, sequence: 0, historyFloor: oldFloored.sequence, updatedAt: new Date(),
    }).run();
    expect((await app.request(feedPath(quiet, "community") + "/read", {
      cookie: viewer, method: "PUT", json: { sequence: 1 },
    })).status).toBe(200);

    const positions = app.db.select().from(chatReadPosition).all();
    const expected = [
      { communityId: east, unread: 1 },
      { communityId: floored, unread: 1 },
      { communityId: own, unread: 0 },
      { communityId: quiet, unread: 0 },
      { communityId: west, unread: 3 },
    ];
    expect(await totals()).toEqual(expected);
    for (const entry of expected) {
      expect(await summaryTotal(entry.communityId)).toBe(entry.unread);
    }
    expect(await totals()).toEqual(expected);
    expect(app.db.select().from(chatReadPosition).all()).toEqual(positions);

    // The owner wrote every message in their communities and is not a member of the viewer's own group.
    expect(await totals(owner)).toEqual([east, floored, hidden, quiet, west].map((communityId) => ({ communityId, unread: 0 })));

    expect((await app.request("/api/me/communities/overview")).status).toBe(401);

    app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, westMembershipId)).run();
    expect(await totals()).toEqual(expected.filter((entry) => entry.communityId !== west));
  } finally {
    await app.close();
  }
});
