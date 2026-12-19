import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { communitiesDashboardSchema } from "#communities/contracts";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { meetup } from "../db/schema.js";
import { membership, user } from "#platform/api/schema";
import { openTestApp } from "../testing/test-app.js";

const path = "/api/me/communities/dashboard";

it("answers the whole Communities Dashboard in one response, from each area that is on in each community", async () => {
  const app = await openTestApp();
  try {
    const ownerEmail = "dash-one-owner@example.test";
    const viewerEmail = "dash-one-viewer@example.test";
    const otherEmail = "dash-one-other@example.test";
    for (const email of [ownerEmail, viewerEmail, otherEmail]) await app.register(email);
    const owner = await app.signIn(ownerEmail);
    const viewer = await app.signIn(viewerEmail);
    const other = await app.signIn(otherEmail);
    const accountId = (email: string) => {
      const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, email)).get();
      if (!account) throw new Error("Missing dashboard fixture account");
      return account.id;
    };

    const create = async (name: string, cookie = owner) => {
      const response = await app.request("/api/communities", {
        cookie, headers: { "idempotency-key": randomUUID() },
        json: { name, purpose: "Talk together", guidelines: "Be kind", displayName: "Owner", theme: "grove" },
      });
      expect(response.status).toBe(201);
      return communitySchema.parse(await response.json());
    };
    const join = (communityId: string, email: string) => {
      const id = randomUUID();
      app.db.insert(membership).values({ id, communityId, accountId: accountId(email), displayName: "Viewer", role: "member", createdAt: new Date() }).run();
      return id;
    };
    const post = async (communityId: string, feed: "announcements" | "community") => {
      const response = await app.request(`/api/communities/${communityId}/chat/${feed}/messages`, {
        cookie: owner, headers: { "idempotency-key": randomUUID() }, json: { body: "Private feed text" },
      });
      expect(response.status).toBe(201);
    };
    const setFeature = async (communityId: string, feature: string) => {
      const response = await app.request(`/api/communities/${communityId}/features/${feature}`, {
        method: "PATCH", cookie: owner, json: { mode: "off", expectedMode: "on" },
      });
      expect(response.status).toBe(200);
    };
    const organizerOf = (communityId: string) => {
      const row = app.db.select({ id: membership.id }).from(membership).where(and(eq(membership.communityId, communityId), eq(membership.role, "owner"))).get();
      if (!row) throw new Error("Missing dashboard fixture organizer");
      return row.id;
    };
    const planMeetup = (communityId: string, status: "confirmed" | "proposed", offset: number) => app.db.insert(meetup).values({
      id: randomUUID(), organizerId: organizerOf(communityId), title: `${status} ${offset}`, status, communityId,
      createOperationKey: randomUUID(), createFingerprint: randomUUID(), description: "Private description",
      startAt: new Date(Date.parse("2040-01-15T10:00:00Z") + offset * 60_000), planningZone: "UTC", durationMinutes: 60,
      mode: "hybrid", location: "Private address", meetingUrl: "https://example.test/private", createdAt: new Date(), updatedAt: new Date(),
    }).run();
    const dashboard = async (cookie = viewer) => {
      const response = await app.request(path, { cookie });
      expect(response.status).toBe(200);
      return communitiesDashboardSchema.parse(await response.json());
    };
    const names = (rows: { communityName: string }[]) => rows.map(({ communityName }) => communityName);

    const everything = await create("A everything");
    const noMeetups = await create("B no meetups");
    const noChat = await create("C no chat");
    const noAnnouncements = await create("D no announcements");
    const suspended = await create("E suspended");
    const former = await create("F former");
    const foreign = await create("G not a member");
    const others = await create("H other account's", other);
    const mine = [everything, noMeetups, noChat, noAnnouncements, suspended, former];
    const memberships = new Map(mine.map(({ id }) => [id, join(id, viewerEmail)]));
    for (const { id } of [...mine, foreign]) {
      await post(id, "announcements");
      await post(id, "community");
    }
    for (const { id } of [...mine, foreign]) {
      planMeetup(id, "confirmed", 1);
      planMeetup(id, "proposed", 2);
    }
    await setFeature(noMeetups.id, "meetups");
    await setFeature(noChat.id, "chat");
    await setFeature(noAnnouncements.id, "announcements");

    const page = await dashboard();
    expect(page.hasCommunities).toBe(true);
    expect(new Set([...page.upcoming, ...page.needsReply].map(({ communityName }) => communityName))).toEqual(new Set([
      everything.name, noChat.name, noAnnouncements.name, suspended.name, former.name,
    ]));
    // One confirmed and one proposed in each of the five communities with Meetups on.
    expect([page.upcomingTotal, page.needsReplyTotal]).toEqual([5, 5]);
    expect(names(page.unreadAnnouncements)).toEqual([everything.name, noMeetups.name, suspended.name, former.name]);
    expect(names(page.unreadCommunityChat)).toEqual([everything.name, noMeetups.name, noAnnouncements.name, suspended.name, former.name]);

    app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, memberships.get(suspended.id) ?? "")).run();
    app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, memberships.get(former.id) ?? "")).run();
    const after = await dashboard();
    expect([after.upcomingTotal, after.needsReplyTotal]).toEqual([3, 3]);
    expect(names(after.unreadAnnouncements)).toEqual([everything.name, noMeetups.name]);
    expect(names(after.unreadCommunityChat)).toEqual([everything.name, noMeetups.name, noAnnouncements.name]);
    expect(new Set([...after.upcoming, ...after.needsReply].map(({ communityName }) => communityName))).toEqual(new Set([
      everything.name, noChat.name, noAnnouncements.name,
    ]));
    for (const row of [...after.upcoming, ...after.needsReply, ...after.unreadAnnouncements, ...after.unreadCommunityChat]) {
      expect([foreign.id, others.id, suspended.id, former.id]).not.toContain(row.communityId);
    }

    const theirs = await dashboard(other);
    expect(names(theirs.unreadCommunityChat)).toEqual([]);
    expect(theirs.hasCommunities).toBe(true);
    expect([theirs.upcomingTotal, theirs.needsReplyTotal]).toEqual([0, 0]);

    for (const removed of ["announcements", "chat"]) expect((await app.request(`${path}/${removed}`, { cookie: viewer })).status).toBe(404);
    expect((await app.request(path)).status).toBe(401);
  } finally {
    await app.close();
  }
});
