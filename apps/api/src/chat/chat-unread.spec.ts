import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { chatMessageSchema, chatPageSchema, chatUnreadSummarySchema } from "../../../../libs/contracts/src/chat.js";
import type { ChatFeed } from "../../../../libs/contracts/src/chat.js";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { chatReadPosition } from "../db/schema.js";
import { membership, user } from "#platform/api/schema";
import { openTestApp } from "../testing/test-app.js";

const body = "Private unread feed text";

async function openScenario() {
  const app = await openTestApp();
  const ownerEmail = "unread-owner@example.test";
  const viewerEmail = "unread-viewer@example.test";
  await app.register(ownerEmail);
  await app.register(viewerEmail);
  const owner = await app.signIn(ownerEmail);
  const viewer = await app.signIn(viewerEmail);
  const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, viewerEmail)).get();
  if (!account) throw new Error("Missing unread viewer account");
  const accountId = account.id;

  async function createCommunity(name: string) {
    const response = await app.request("/api/communities", {
      cookie: owner, headers: { "idempotency-key": randomUUID() },
      json: { name, purpose: "Talk together", guidelines: "Be kind", displayName: "Owner", theme: "grove" },
    });
    expect(response.status).toBe(201);
    return communitySchema.parse(await response.json());
  }
  function addViewer(communityId: string) {
    const id = randomUUID();
    app.db.insert(membership).values({ id, communityId, accountId, displayName: "Viewer", role: "member", createdAt: new Date() }).run();
    return id;
  }
  const feedPath = (communityId: string, feed: ChatFeed) => `/api/communities/${communityId}/chat/${feed}`;
  async function send(communityId: string, feed: ChatFeed, cookie = owner) {
    const response = await app.request(feedPath(communityId, feed) + "/messages", {
      cookie, headers: { "idempotency-key": randomUUID() }, json: { body },
    });
    expect(response.status).toBe(201);
    return chatMessageSchema.parse(await response.json());
  }
  async function catchUp(communityId: string, feed: ChatFeed, sequence: number) {
    expect((await app.request(feedPath(communityId, feed) + "/read", { cookie: viewer, method: "PUT", json: { sequence } })).status).toBe(200);
  }
  async function summary(communityId: string, cookie = viewer) {
    const response = await app.request(`/api/communities/${communityId}/chat/unread`, { cookie });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    return chatUnreadSummarySchema.parse(await response.json());
  }
  async function feedUnread(communityId: string, feed: ChatFeed) {
    const response = await app.request(feedPath(communityId, feed) + "/messages", { cookie: viewer });
    expect(response.status).toBe(200);
    return chatPageSchema.parse(await response.json()).unreadCount;
  }
  return { app, account, owner, viewer, createCommunity, addViewer, feedPath, send, catchUp, summary, feedUnread };
}

it("summarizes unread Announcements and Community Chat for one community without updating read positions", async () => {
  const { app, owner, viewer, createCommunity, addViewer, feedPath, send, catchUp, summary, feedUnread } = await openScenario();
  try {
    const home = await createCommunity("Home group");
    addViewer(home.id);
    expect(await summary(home.id)).toEqual({ announcements: 0, community: 0 });

    const first = await send(home.id, "announcements");
    const second = await send(home.id, "announcements");
    await send(home.id, "community");
    expect(await summary(home.id)).toEqual({ announcements: 2, community: 1 });

    const own = await send(home.id, "community", viewer);
    expect(await summary(home.id)).toEqual({ announcements: 2, community: 1 });

    expect((await app.request(feedPath(home.id, "announcements") + `/messages/${first.id}`, {
      cookie: owner, method: "DELETE", json: { expectedVersion: 1, operationKey: randomUUID() },
    })).status).toBe(200);
    expect(await summary(home.id)).toEqual({ announcements: 1, community: 1 });

    const positions = app.db.select().from(chatReadPosition).all();
    await summary(home.id);
    await summary(home.id);
    expect(app.db.select().from(chatReadPosition).all()).toEqual(positions);

    const current = await summary(home.id);
    expect(await feedUnread(home.id, "announcements")).toBe(current.announcements);
    expect(await feedUnread(home.id, "community")).toBe(current.community);

    await catchUp(home.id, "announcements", second.sequence);
    expect(await summary(home.id)).toEqual({ announcements: 0, community: 1 });
    await catchUp(home.id, "community", own.sequence);
    expect(await summary(home.id)).toEqual({ announcements: 0, community: 0 });

    const response = await app.request(`/api/communities/${home.id}/chat/unread`, { cookie: viewer });
    const text = await response.text();
    expect(chatUnreadSummarySchema.parse(JSON.parse(text))).toEqual({ announcements: 0, community: 0 });
    expect(text).not.toContain(body);
  } finally {
    await app.close();
  }
});

it("scopes the unread summary to the requested community and the caller's active membership", async () => {
  const { app, account, viewer, createCommunity, addViewer, send, catchUp, summary, feedUnread } = await openScenario();
  try {
    const home = await createCommunity("Home scope");
    const other = await createCommunity("Other scope");
    const foreign = await createCommunity("Foreign scope");
    const homeMember = addViewer(home.id);
    addViewer(other.id);

    await send(home.id, "announcements");
    const otherAnnouncement = await send(other.id, "announcements");
    await send(other.id, "community");
    await send(other.id, "community");
    const otherLast = await send(other.id, "community");
    expect(await summary(home.id)).toEqual({ announcements: 1, community: 0 });
    expect(await summary(other.id)).toEqual({ announcements: 1, community: 3 });

    await catchUp(other.id, "announcements", otherAnnouncement.sequence);
    await catchUp(other.id, "community", otherLast.sequence);
    expect(await summary(other.id)).toEqual({ announcements: 0, community: 0 });
    expect(await summary(home.id)).toEqual({ announcements: 1, community: 0 });
    expect(await feedUnread(home.id, "announcements")).toBe(1);

    const denied = async (path: string) => {
      const response = await app.request(path, { cookie: viewer });
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ code: "COMMUNITY_NOT_FOUND" });
    };
    await denied(`/api/communities/${foreign.id}/chat/unread`);
    await denied(`/api/communities/${randomUUID()}/chat/unread`);
    expect((await app.request(`/api/communities/${home.id}/chat/unread`)).status).toBe(401);

    for (const status of ["suspended", "revoked"] as const) {
      app.db.update(membership).set({ status }).where(eq(membership.id, homeMember)).run();
      await denied(`/api/communities/${home.id}/chat/unread`);
      expect(await summary(other.id)).toEqual({ announcements: 0, community: 0 });
    }
    app.db.update(membership).set({ status: "active" }).where(eq(membership.id, homeMember)).run();
    expect(await summary(home.id)).toEqual({ announcements: 1, community: 0 });

    app.db.update(user).set({ status: "suspended" }).where(eq(user.id, account.id)).run();
    for (const id of [home.id, other.id]) {
      expect((await app.request(`/api/communities/${id}/chat/unread`, { cookie: viewer })).status).toBe(401);
    }
  } finally {
    await app.close();
  }
});
