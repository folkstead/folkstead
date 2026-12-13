import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { chatUnreadSummarySchema } from "#chat/contracts";
import { communityHomeSchema, communityUnreadTotalsSchema } from "#communities/contracts";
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
    expect(meetupPrioritiesSchema.parse(home.areas[0]?.data)).toEqual({ nextConfirmed: null, needsReply: [], changeNotices: [] });
    expect(chatUnreadSummarySchema.parse(home.areas[1]?.data)).toEqual({ announcements: 0, community: 0 });
    expect(communityUnreadTotalsSchema.parse(await (await app.request("/api/me/communities/unread", { cookie })).json())).toEqual([]);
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
