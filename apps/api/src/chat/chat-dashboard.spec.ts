import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { expect, it } from "vitest";
import { chatMessageSchema, chatPageSchema } from "../../../../libs/contracts/src/chat.js";
import { dashboardUnreadCommunitiesSchema } from "../../../../libs/contracts/src/communities-dashboard.js";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { chatReadPosition } from "../db/schema.js";
import { membership, user } from "#platform/api/schema";
import { openTestApp } from "../testing/test-app.js";

it("summarizes unread chat feeds independently for active memberships without updating read positions", async () => {
  const app = await openTestApp();
  try {
    const ownerEmail = "announcement-owner@example.test";
    const viewerEmail = "announcement-viewer@example.test";
    await app.register(ownerEmail);
    await app.register(viewerEmail);
    const owner = await app.signIn(ownerEmail);
    const viewer = await app.signIn(viewerEmail);
    const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, viewerEmail)).get();
    if (!account) throw new Error("Missing dashboard viewer account");

    async function createCommunity(name: string, cookie: string, theme = "grove") {
      const response = await app.request("/api/communities", {
        cookie, headers: { "idempotency-key": randomUUID() },
        json: { name, purpose: "Talk together", guidelines: "Be kind", displayName: "Owner", theme },
      });
      expect(response.status).toBe(201);
      return communitySchema.parse(await response.json());
    }
    const west = await createCommunity("West group", owner);
    const east = await createCommunity("East group", owner, "berry");
    const logoResponse = await app.request(`/api/communities/${east.id}/logo`, {
      method: "PUT", cookie: owner, headers: { "content-type": "image/png" },
      body: new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: "blue" } }).png().toBuffer()),
    });
    expect(logoResponse.status).toBe(204);
    const eastLogoVersion = communitySchema.parse(await (await app.request(`/api/communities/${east.slug}`, { cookie: owner })).json()).logoVersion;
    expect(eastLogoVersion).toMatch(/^[a-f0-9]{16}$/);
    const quiet = await createCommunity("Quiet group", owner);
    const own = await createCommunity("Own group", viewer);
    const privateGroup = await createCommunity("Private group", owner);
    const westMembershipId = randomUUID();
    app.db.insert(membership).values([
      { id: westMembershipId, communityId: west.id },
      { id: randomUUID(), communityId: east.id },
      { id: randomUUID(), communityId: quiet.id },
    ].map((entry) => ({ ...entry, accountId: account.id, displayName: "Viewer", role: "member" as const, createdAt: new Date() }))).run();

    const announcementDashboardPath = "/api/me/communities/dashboard/announcements";
    const chatDashboardPath = "/api/me/communities/dashboard/chat";
    const feedPath = (communityId: string, feed = "announcements") => `/api/communities/${communityId}/chat/${feed}`;
    async function send(communityId: string, cookie = owner, feed = "announcements") {
      const response = await app.request(feedPath(communityId, feed) + "/messages", {
        cookie, headers: { "idempotency-key": randomUUID() }, json: { body: "Private feed text" },
      });
      expect(response.status).toBe(201);
      return chatMessageSchema.parse(await response.json());
    }
    async function dashboard(path = announcementDashboardPath) {
      const response = await app.request(path, { cookie: viewer });
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      return dashboardUnreadCommunitiesSchema.parse(await response.json());
    }
    async function unreadCount(communityId: string) {
      const response = await app.request(feedPath(communityId) + "/messages", { cookie: viewer });
      expect(response.status).toBe(200);
      return chatPageSchema.parse(await response.json()).unreadCount;
    }

    const westAnnouncement = await send(west.id);
    const eastAnnouncement = await send(east.id);
    const eastChat = await send(east.id, owner, "community");
    const removed = await send(quiet.id);
    const quietChat = await send(quiet.id, owner, "community");
    await send(own.id, viewer);
    await send(own.id, viewer, "community");
    await send(privateGroup.id);
    await send(privateGroup.id, owner, "community");
    expect((await app.request(feedPath(quiet.id) + `/messages/${removed.id}`, {
      cookie: owner, method: "DELETE", json: { expectedVersion: 1, operationKey: randomUUID() },
    })).status).toBe(200);
    async function catchUp(communityId: string, sequence: number, cookie = viewer, feed = "announcements") {
      expect((await app.request(feedPath(communityId, feed) + "/read", {
        cookie, method: "PUT", json: { sequence },
      })).status).toBe(200);
    }
    await catchUp(east.id, eastChat.sequence, viewer, "community");
    await catchUp(west.id, westAnnouncement.sequence, owner);
    const positions = app.db.select().from(chatReadPosition).all();

    const eastEntry = {
      communityName: east.name, communitySlug: east.slug, communityId: east.id, communityTheme: "berry", communityHasLogo: true, communityLogoVersion: eastLogoVersion,
    };
    const quietEntry = { communityName: quiet.name, communitySlug: quiet.slug, communityId: quiet.id, communityTheme: "grove", communityHasLogo: false };
    const westEntry = { communityName: west.name, communitySlug: west.slug, communityId: west.id, communityTheme: "grove", communityHasLogo: false };
    expect(await dashboard()).toEqual([eastEntry, westEntry]);
    expect(await dashboard(chatDashboardPath)).toEqual([quietEntry]);
    expect((await app.request(announcementDashboardPath)).status).toBe(401);
    expect((await app.request(chatDashboardPath)).status).toBe(401);
    expect(await dashboard()).toEqual([eastEntry, westEntry]);
    expect(await dashboard(chatDashboardPath)).toEqual([quietEntry]);
    expect(app.db.select().from(chatReadPosition).all()).toEqual(positions);
    expect(await Promise.all([east.id, west.id, quiet.id, own.id].map(unreadCount))).toEqual([1, 1, 0, 0]);

    await catchUp(east.id, eastAnnouncement.sequence);
    expect(await unreadCount(east.id)).toBe(0);
    expect(await dashboard()).toEqual([westEntry]);
    expect(await dashboard(chatDashboardPath)).toEqual([quietEntry]);

    await catchUp(quiet.id, quietChat.sequence, viewer, "community");
    expect(await dashboard(chatDashboardPath)).toEqual([]);

    app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, westMembershipId)).run();
    expect(await dashboard()).toEqual([]);
    expect(await dashboard(chatDashboardPath)).toEqual([]);
    expect((await app.request(feedPath(west.id) + "/messages", { cookie: viewer })).status).toBe(404);
  } finally {
    await app.close();
  }
});
