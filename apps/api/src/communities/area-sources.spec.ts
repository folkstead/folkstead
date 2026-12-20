import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { chatUnreadSummarySchema } from "#chat/contracts";
import { communityHomeSchema, communitiesOverviewSchema } from "#communities/contracts";
import { communityAreas } from "#contracts/areas";
import { meetupPrioritiesSchema } from "../../../../libs/contracts/src/meetup.js";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { openTestApp } from "../testing/test-app.js";

it("serves Home from the registered Meetups and Chat sources, in area order", async () => {
  const app = await openTestApp();
  try {
    await app.register("home-areas@example.test");
    const cookie = await app.signIn("home-areas@example.test");
    const created = await app.request("/api/communities", {
      cookie, headers: { "idempotency-key": randomUUID() },
      json: { name: "Home areas group", purpose: "Make plans", guidelines: "Be kind", displayName: "Owner", theme: "grove" },
    });
    expect(created.status).toBe(201);
    const { id } = communitySchema.parse(await created.json());
    const response = await app.request(`/api/communities/${id}/home`, { cookie });
    expect(response.status).toBe(200);
    const home = communityHomeSchema.parse(await response.json());
    expect(home.areas.map((area) => area.id)).toEqual(["meetups", "chat"]);
    expect(meetupPrioritiesSchema.parse(home.areas[0]?.data)).toEqual({ nextConfirmed: null, needsReply: [], needsReplyTotal: 0, changeNotices: [] });
    expect(chatUnreadSummarySchema.parse(home.areas[1]?.data)).toEqual({ announcements: 0, community: 0 });
    expect(communitiesOverviewSchema.parse(await (await app.request("/api/me/communities/overview", { cookie })).json())).toEqual([{ communityId: id, unread: 0, needsReply: 0, nextStartAt: null }]);
  } finally {
    await app.close();
  }
});

it("registers a source for every area that contributes unread counts or a main or grouped Home card", async () => {
  const app = await openTestApp();
  try {
    const sources = app.areaSources();
    for (const area of communityAreas) {
      const source = sources.filter(({ area: id }) => id === area.id);
      expect(source.length, area.id).toBeLessThanOrEqual(1);
      if (area.contributes.unread) expect(typeof source[0]?.unread, area.id).toBe("function");
      if (area.contributes.homeCards?.some(({ slot }) => slot === "main" || slot === "grouped")) expect(typeof source[0]?.home, area.id).toBe("function");
    }
    expect(sources.map(({ area }) => area).sort()).toEqual(["chat", "meetups"]);
  } finally {
    await app.close();
  }
});

it("drops the Members Directory from a community's features when staff lock it, and restores it when they release it", async () => {
  const app = await openTestApp({ staffEmails: ["areas-staff@example.test"] });
  try {
    for (const email of ["areas-staff@example.test", "areas-locked-owner@example.test"]) await app.register(email);
    const staff = await app.signIn("areas-staff@example.test");
    const owner = await app.signIn("areas-locked-owner@example.test");
    const created = await app.request("/api/communities", {
      cookie: owner, headers: { "idempotency-key": randomUUID() },
      json: { name: "Locked areas group", purpose: "Make plans", guidelines: "Be kind", displayName: "Owner", theme: "grove" },
    });
    expect(created.status).toBe(201);
    const { id, slug, features } = communitySchema.parse(await created.json());
    expect(features).toEqual(["members-directory", "discussions", "discussion-photos", "meetups", "find-a-time", "meetup-feedback", "meetup-photos", "attendee-names", "chat", "announcements", "direct-messages", "direct-message-photos", "chat-photos", "join-notices", "attendance-notices"]);
    const read = async () => communitySchema.parse(await (await app.request("/api/communities/" + slug, { cookie: owner })).json()).features;
    const access = (next: object, expected: object) => app.request(`/api/staff/communities/${id}/access`, { method: "PATCH", cookie: staff, json: { ...next, expected } });
    const follow = { plan: "standard", availability: {} };
    const locked = { plan: "standard", availability: { "members-directory": "unavailable" } };
    expect((await access(locked, follow)).status).toBe(200);
    expect(await read()).toEqual(["discussions", "discussion-photos", "meetups", "find-a-time", "meetup-feedback", "meetup-photos", "attendee-names", "chat", "announcements", "direct-messages", "direct-message-photos", "chat-photos", "join-notices", "attendance-notices"]);
    expect((await app.request(`/api/communities/${id}/home`, { cookie: owner })).status).toBe(200);
    expect((await access(follow, locked)).status).toBe(200);
    expect(await read()).toEqual(["members-directory", "discussions", "discussion-photos", "meetups", "find-a-time", "meetup-feedback", "meetup-photos", "attendee-names", "chat", "announcements", "direct-messages", "direct-message-photos", "chat-photos", "join-notices", "attendance-notices"]);
  } finally {
    await app.close();
  }
});
