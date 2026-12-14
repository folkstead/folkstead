import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { chatPageSchema } from "#contracts/chat";
import { dailyTipListSchema } from "#contracts/daily-tips";
import { community } from "#platform/api/schema";
import { addMember, createCommunity, createPerson, setSwitches } from "../testing/community-world.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let ownerCookie: string;
let memberCookie: string;
let memberId: string;
let communityId: string;
let otherId: string;
let restartId: string;
let zoneId: string;

const tipsPath = (id: string) => `/api/communities/${id}/chat/daily-tips`;
const chatPath = (id: string) => `/api/communities/${id}/chat/community`;
const replacements = ["Introduce yourself in Community Chat.", "Check the meetup details before leaving."];

beforeAll(async () => {
  app = await openTestApp();
  const owner = await createPerson(app, "daily-tips-owner@example.test");
  const member = await createPerson(app, "daily-tips-member@example.test");
  ownerCookie = owner.cookie;
  memberCookie = member.cookie;
  communityId = await createCommunity(app, owner, "Local Tip");
  otherId = await createCommunity(app, member, "Other Tip");
  restartId = await createCommunity(app, owner, "Restart Tip");
  zoneId = await createCommunity(app, owner, "Zone Change Tip");
  memberId = addMember(app, communityId, member, "Member");
});

afterAll(async () => { await app?.close(); });

async function messages(id: string, cookie = memberCookie) {
  const response = await app.request(chatPath(id) + "/messages", { cookie });
  expect(response.status).toBe(200);
  return chatPageSchema.parse(await response.json()).items;
}

describe("Daily Tip", () => {
  it("starts off and lets only the owner replace this community's library", async () => {
    expect((await app.request(tipsPath(communityId), { cookie: memberCookie })).status).toBe(404);
    const settings = tipsPath(communityId) + "/settings";
    const read = await app.request(settings, { cookie: ownerCookie });
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({ tips: [], revision: 0 });
    const json = { tips: replacements, expectedRevision: 0 };
    expect((await app.request(settings, { cookie: memberCookie })).status).toBe(404);
    expect((await app.request(settings, { method: "PUT", cookie: memberCookie, json })).status).toBe(404);
    expect((await app.request(settings, { method: "PUT", cookie: ownerCookie, json })).status).toBe(200);
    expect((await app.request(settings, { method: "PUT", cookie: ownerCookie, json: { ...json, tips: ["Stale edit"] } })).status).toBe(409);
    app.publishDueScheduledPosts(new Date("2026-03-08T07:59:59Z"));
    expect(await messages(communityId)).toEqual([]);
    expect((await app.request(tipsPath(communityId), { cookie: memberCookie })).status).toBe(404);
  });

  it("fills each local day once across a DST change and keeps cards out of unread counts and member actions", async () => {
    app.db.update(community).set({ timeZone: "America/Los_Angeles" }).where(eq(community.id, communityId)).run();
    setSwitches(app, communityId, { "daily-tip": "on" });
    for (const instant of ["2026-03-08T07:59:58Z", "2026-03-08T07:59:59Z", "2026-03-08T08:00:00Z", "2026-03-09T06:59:59Z"]) {
      app.publishDueScheduledPosts(new Date(instant));
    }
    const posted = (await messages(communityId)).filter(({ createdAt }) => createdAt.startsWith("2026-03-08"));
    expect(posted).toHaveLength(2);
    const text = posted.map(({ author, isOwn, notice }) => {
      expect(author).toBeNull();
      expect(isOwn).toBe(false);
      if (notice?.kind !== "daily-tip") throw new Error("Expected a daily tip.");
      return notice.text;
    });
    expect(text.sort()).toEqual([...replacements].sort());
    const tip = posted[0];
    if (!tip) throw new Error("Expected a published tip");
    expect(tip.poll).toBeUndefined();
    const page = await app.request(chatPath(communityId) + "/messages", { cookie: memberCookie });
    expect(chatPageSchema.parse(await page.json()).unreadCount).toBe(0);
    const removed = await app.request(chatPath(communityId) + "/messages/" + tip.id, {
      method: "DELETE", cookie: ownerCookie, json: { expectedVersion: 1, operationKey: randomUUID() },
    });
    expect(removed.status).toBe(404);
    const vote = await app.request(chatPath(communityId) + "/messages/" + tip.id + "/poll", {
      method: "PUT", cookie: ownerCookie, json: { action: "vote", optionIndex: 0, operationKey: randomUUID() },
    });
    expect(vote.status).toBe(404);

    const list = await app.request(tipsPath(communityId), { cookie: memberCookie });
    expect(await list.json()).toEqual({ tips: replacements });
    expect((await app.request(tipsPath(communityId))).status).toBe(401);
    expect((await app.request(tipsPath(otherId), { cookie: ownerCookie })).status).toBe(404);
    setSwitches(app, otherId, { "daily-tip": "on" });
    const otherList = await app.request(tipsPath(otherId), { cookie: memberCookie });
    const otherText = await otherList.text();
    expect(otherList.status).toBe(200);
    expect(otherText).toContain("Belong to more than one community? Choose the name at the top to switch. Check it before you post.");
    expect(otherText).not.toContain("Introduce yourself in Community Chat.");
    const reset = await app.request(tipsPath(communityId) + "/settings", {
      method: "PUT", cookie: ownerCookie, json: { tips: [], expectedRevision: 1 },
    });
    expect(reset.status).toBe(200);
    const restored = await app.request(tipsPath(communityId), { cookie: memberCookie });
    expect(dailyTipListSchema.parse(await restored.json()).tips).toEqual(dailyTipListSchema.parse(JSON.parse(otherText)).tips);
    const history = (await messages(communityId)).filter(({ createdAt }) => createdAt.startsWith("2026-03-08"));
    expect(history).toEqual(posted);
    setSwitches(app, communityId, { chat: "off", "daily-tip": "on" });
    app.publishDueScheduledPosts(new Date("2026-03-09T07:00:00Z"));
    setSwitches(app, communityId, { "daily-tip": "on" });
    expect((await messages(communityId)).some(({ createdAt }) => createdAt === "2026-03-09T07:00:00.000Z")).toBe(false);
  });

  it("posts the current day on startup and keeps the same card after restarting again", async () => {
    setSwitches(app, restartId, { "daily-tip": "on" });
    await app.restart();
    const posted = await messages(restartId, ownerCookie);
    expect(posted).toHaveLength(1);
    expect(posted[0]?.notice).toMatchObject({ kind: "daily-tip" });
    await app.restart();
    expect(await messages(restartId, ownerCookie)).toEqual(posted);
  });

  it("posts when a zone change advances the local date, once per date when the owner switches back", async () => {
    const earlier = "Pacific/Honolulu";
    const later = "Pacific/Kiritimati";
    const changeZone = (timeZone: string, expectedTimeZone: string) => app.request(
      `/api/communities/${zoneId}/settings/time-zone`,
      { method: "PATCH", cookie: ownerCookie, json: { timeZone, expectedTimeZone } },
    );
    expect((await changeZone(earlier, "UTC")).status).toBe(200);
    setSwitches(app, zoneId, { "daily-tip": "on" });

    // Freeze the date while leaving the scheduler's real timer and API requests running. The zones are 24 hours apart.
    const now = new Date();
    vi.useFakeTimers({ toFake: ["Date"], now });
    try {
      app.publishDueScheduledPosts(now);
      const first = await messages(zoneId, ownerCookie);
      expect(first).toHaveLength(1);
      expect(first[0]?.notice?.kind).toBe("daily-tip");

      expect((await changeZone(later, earlier)).status).toBe(200);
      await expect.poll(async () => (await messages(zoneId, ownerCookie)).length).toBe(2);
      const both = await messages(zoneId, ownerCookie);
      expect(both[0]).toEqual(first[0]);
      expect(both[1]?.notice?.kind).toBe("daily-tip");

      expect((await changeZone(earlier, later)).status).toBe(200);
      app.publishDueScheduledPosts(now);
      expect(await messages(zoneId, ownerCookie)).toEqual(both);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps Daily Tip settings with the owner when community settings are delegated", async () => {
    const base = `/api/communities/${communityId}`;
    const promoted = await app.request(base + `/members/${memberId}/role`, {
      method: "PATCH", cookie: ownerCookie, json: { role: "admin", expectedAccessVersion: 0 },
    });
    expect(promoted.status).toBe(200);
    expect((await app.request(base + "/features", { cookie: memberCookie })).status).toBe(200);
    expect((await app.request(base + "/features/daily-tip", {
      method: "PATCH", cookie: memberCookie, json: { mode: "off", expectedMode: "on" },
    })).status).toBe(404);
    const settings = tipsPath(communityId) + "/settings";
    expect((await app.request(settings, { cookie: memberCookie })).status).toBe(404);
    expect((await app.request(settings, {
      method: "PUT", cookie: memberCookie, json: { tips: replacements, expectedRevision: 0 },
    })).status).toBe(404);
  });
});
