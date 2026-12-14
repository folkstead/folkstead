import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { communitiesSchema, communitySchema } from "../../../../libs/contracts/src/community.js";
import { featureSettingsSchema } from "../../../../libs/contracts/src/features.js";
import type { StaffCommunityAccess } from "../../../../libs/contracts/src/staff-communities.js";
import { staffCommunityDetailSchema, staffCommunityListSchema } from "../../../../libs/contracts/src/staff-communities.js";
import { memberDirectorySchema } from "#members/contracts";
import { community, membership, user } from "#platform/api/schema";
import { staffAccessLog, staffCommunityChange } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

const names = ["staff", "ownerA", "memberA", "ownerB"] as const;
type Name = typeof names[number];
const email = (name: Name) => `staff-access-${name.toLowerCase()}@example.test`;
// Available to call is a second feature; these specs are about the directory, so it stays as a new community has it: off and following.
const atc = { id: "available-to-call", availability: "follow" } as const;
const atcSetting = { id: "available-to-call", mode: "off" } as const;
const follow: StaffCommunityAccess = { plan: "standard", availability: {} };
const unavailable: StaffCommunityAccess = { plan: "standard", availability: { "members-directory": "unavailable" } };
const available: StaffCommunityAccess = { plan: "standard", availability: { "members-directory": "available" } };
// The Discussions, Meetups, and Chat features, which these specs leave at their defaults.
const otherIds = ["discussions", "discussion-photos", "meetups", "find-a-time", "meetup-feedback", "meetup-photos", "attendee-names", "chat", "announcements", "direct-messages", "direct-message-photos", "chat-photos", "join-notices", "attendance-notices"];
const offIds = ["celebrations", "daily-tip", "daily-roundup"];
const discussionSettings = [...otherIds.map((id) => ({ id, mode: "on" })), ...offIds.map((id) => ({ id, mode: "off" }))];
const discussionAccess = [...otherIds, ...offIds].map((id) => ({ id, availability: "follow" }));

let app: TestApp;
let cookies: Record<Name, string>;
let a = "";
let b = "";

const code = async (response: Response) => z.looseObject({ code: z.string().optional() }).parse(await response.json()).code;
const staffGet = (path: string, name: Name = "staff") => app.request("/api/staff/communities" + path, { cookie: cookies[name] });
const write = (id: string, json: object, name: Name = "staff") => app.request(`/api/staff/communities/${id}/access`, { method: "PATCH", cookie: cookies[name], json });
const setAccess = async (id: string, next: StaffCommunityAccess, expected: StaffCommunityAccess) => {
  const response = await write(id, { ...next, expected });
  expect(response.status).toBe(200);
  return staffCommunityDetailSchema.parse(await response.json());
};
const community_ = (id: string, path: string, name: Name = "memberA") => app.request(`/api/communities/${id}${path}`, { cookie: cookies[name] });
const slugOf = (id: string) => app.db.select({ slug: community.slug }).from(community).where(eq(community.id, id)).get()?.slug;
const switches = (id: string) => app.db.select({ value: community.featureSwitches }).from(community).where(eq(community.id, id)).get()?.value;
const changes = (id: string) => app.db.select().from(staffCommunityChange).where(eq(staffCommunityChange.communityId, id)).orderBy(asc(staffCommunityChange.createdAt)).all();
const setSwitch = (id: string, mode: "on" | "off", expectedMode: "on" | "off", name: Name = "ownerA") =>
  app.request(`/api/communities/${id}/features/members-directory`, { method: "PATCH", cookie: cookies[name], json: { mode, expectedMode } });

async function createCommunity(name: string, cookie: string) {
  const response = await app.request("/api/communities", {
    cookie, headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Talk together", guidelines: "Be kind.", theme: "grove", displayName: "Owner" },
  });
  expect(response.status).toBe(201);
  return communitySchema.parse(await response.json()).id;
}

beforeAll(async () => {
  app = await openTestApp({ staffEmails: [email("staff")] });
  cookies = { staff: "", ownerA: "", memberA: "", ownerB: "" };
  for (const name of names) await app.register(email(name));
  for (const name of names) cookies[name] = await app.signIn(email(name));
  a = await createCommunity("Alpha access", cookies.ownerA);
  b = await createCommunity("Beta access", cookies.ownerB);
  const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, email("memberA"))).get();
  if (!account) throw new Error("Missing fixture account");
  app.db.insert(membership).values({ id: randomUUID(), communityId: a, accountId: account.id, displayName: "Maya", role: "member", createdAt: new Date() }).run();
});

afterAll(async () => app?.close());

describe("who can reach it", () => {
  it("gives only staff the list, the record and the write; others get not found, signed out gets 401", async () => {
    for (const name of ["ownerA", "memberA", "ownerB"] as const) {
      for (const response of [await staffGet("", name), await staffGet("/" + a, name), await write(a, { ...follow, expected: follow }, name)]) {
        expect(response.status).toBe(404);
        expect(await code(response)).toBe("NOT_FOUND");
      }
    }
    for (const response of [await app.request("/api/staff/communities"), await app.request("/api/staff/communities/" + a), await app.request(`/api/staff/communities/${a}/access`, { method: "PATCH", json: { ...follow, expected: follow } })]) {
      expect(response.status).toBe(401);
    }
    expect(changes(a)).toEqual([]);
  });

  it("lets staff list every community by name with nothing but id, name, slug, plan and overrides", async () => {
    const response = await staffGet("");
    expect(response.status).toBe(200);
    const body = staffCommunityListSchema.parse(await response.json());
    expect(body.communities.map(({ name }) => name)).toEqual(["Alpha access", "Beta access"]);
    expect(body.communities[0]).toEqual({ id: a, name: "Alpha access", slug: slugOf(a), plan: "standard", overrides: 0 });
  });

  it("reads one community, lists every feature, and does not log to the report access log", async () => {
    const detail = staffCommunityDetailSchema.parse(await (await staffGet("/" + a)).json());
    expect(detail).toEqual({ id: a, name: "Alpha access", slug: slugOf(a), plan: "standard", features: [{ id: "members-directory", availability: "follow" }, atc, ...discussionAccess], changes: [] });
    expect(app.db.select().from(staffAccessLog).all()).toEqual([]);
    expect((await staffGet("/" + randomUUID())).status).toBe(404);
  });

  it("rejects a malformed body and an unknown community", async () => {
    for (const body of [{}, { ...follow, expected: follow, extra: 1 }, { plan: "gold", availability: {}, expected: follow }, { plan: "standard", availability: { nope: "available" }, expected: follow }, { plan: "standard", availability: { "members-directory": "maybe" }, expected: follow }, { ...follow }]) {
      expect((await write(a, body)).status).toBe(400);
    }
    expect((await write(randomUUID(), { ...follow, expected: follow })).status).toBe(404);
  });
});

describe("making the directory unavailable", () => {
  it("hides it from members, locks the owner out of the switch, and leaves the choice stored", async () => {
    const before = switches(a);
    const detail = await setAccess(a, unavailable, follow);
    expect(detail.features).toEqual([{ id: "members-directory", availability: "unavailable", locked: "plan" }, atc, ...discussionAccess]);
    expect((await community_(a, "/members")).status).toBe(404);
    const mine = communitiesSchema.parse(await (await app.request("/api/me/communities", { cookie: cookies.memberA })).json());
    expect(mine.find(({ id }) => id === a)?.features).toEqual(otherIds);
    expect(featureSettingsSchema.parse(await (await community_(a, "/features", "ownerA")).json()).features)
      .toEqual([{ id: "members-directory", mode: "on", locked: "plan" }, atcSetting, ...discussionSettings]);
    for (const [mode, expectedMode] of [["on", "on"], ["off", "on"]] as const) {
      const attempt = await setSwitch(a, mode, expectedMode);
      expect(attempt.status).toBe(409);
      expect(await code(attempt)).toBe("COMMUNITY_SETTINGS_CONFLICT");
    }
    expect(switches(a)).toBe(before);
    expect(memberDirectorySchema.safeParse(await (await community_(a, "/members/choices")).json()).success).toBe(true);
    expect((await community_(a, "/members/choices")).status).toBe(200);
  });

  it("is unchanged for another community", async () => {
    expect((await community_(b, "/members", "ownerB")).status).toBe(200);
    expect(featureSettingsSchema.parse(await (await community_(b, "/features", "ownerB")).json()).features).toEqual([{ id: "members-directory", mode: "on" }, atcSetting, ...discussionSettings]);
    expect(staffCommunityDetailSchema.parse(await (await staffGet("/" + b)).json()).changes).toEqual([]);
    const list = staffCommunityListSchema.parse(await (await staffGet("")).json());
    expect(list.communities.map(({ overrides }) => overrides)).toEqual([1, 0]);
  });

  it("returns the directory with the same members when access follows the plan again, and keeps the owner's choice", async () => {
    const hidden = memberDirectorySchema.parse(await (await community_(a, "/members/choices")).json());
    await setAccess(a, follow, unavailable);
    const restored = memberDirectorySchema.parse(await (await community_(a, "/members")).json());
    expect(restored).toEqual(hidden);
    expect(switches(a)).toBe("{}");
  });

  it("keeps an owner's off choice through the lock and lets the owner turn it on afterwards", async () => {
    expect((await setSwitch(a, "off", "on")).status).toBe(200);
    await setAccess(a, unavailable, follow);
    expect((await setSwitch(a, "on", "off")).status).toBe(409);
    await setAccess(a, available, unavailable);
    expect((await community_(a, "/members")).status).toBe(404);
    expect(featureSettingsSchema.parse(await (await community_(a, "/features", "ownerA")).json()).features).toEqual([{ id: "members-directory", mode: "off" }, atcSetting, ...discussionSettings]);
    expect((await setSwitch(a, "on", "off")).status).toBe(200);
    expect((await community_(a, "/members")).status).toBe(200);
  });

  it("returns the directory when access is made available, with the owner's choice", async () => {
    await setAccess(a, follow, available);
    await setAccess(a, available, follow);
    expect((await community_(a, "/members")).status).toBe(200);
    await setAccess(a, follow, available);
  });
});

describe("writing access", () => {
  it("answers a stale expected state with a conflict and writes nothing", async () => {
    const before = changes(a).length;
    const stale = await write(a, { ...unavailable, expected: unavailable });
    expect(stale.status).toBe(409);
    expect(await code(stale)).toBe("COMMUNITY_SETTINGS_CONFLICT");
    expect((await community_(a, "/members")).status).toBe(200);
    expect(changes(a)).toHaveLength(before);
  });

  it("accepts a retry of the same write without a second change", async () => {
    await setAccess(a, unavailable, follow);
    const count = changes(a).length;
    const retry = await write(a, { ...unavailable, expected: follow });
    expect(retry.status).toBe(200);
    expect(staffCommunityDetailSchema.parse(await retry.json()).features[0]).toMatchObject({ availability: "unavailable" });
    expect(changes(a)).toHaveLength(count);
    await setAccess(a, follow, unavailable);
  });

  it("does not touch the owner's stored switches", async () => {
    const before = switches(a);
    await setAccess(a, { plan: "plus", availability: { "members-directory": "unavailable" } }, follow);
    expect(switches(a)).toBe(before);
    await setAccess(a, follow, { plan: "plus", availability: { "members-directory": "unavailable" } });
  });

  it("does not write over a competing change made after it was read", async () => {
    app.db.update(community).set({ featureAvailability: JSON.stringify({ "members-directory": "available" }) }).where(eq(community.id, b)).run();
    const response = await write(b, { ...unavailable, expected: follow });
    expect(response.status).toBe(409);
    expect(app.db.select({ value: community.featureAvailability }).from(community).where(eq(community.id, b)).get()?.value).toBe(JSON.stringify({ "members-directory": "available" }));
    app.db.update(community).set({ featureAvailability: "{}" }).where(eq(community.id, b)).run();
  });
});

describe("the change record", () => {
  it("lists each change newest first with the staff member's name, and records plan changes", async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    const detail = await setAccess(a, { plan: "plus", availability: { "members-directory": "available" } }, follow);
    expect(detail.plan).toBe("plus");
    const latest = detail.changes.slice(0, 2).map(({ kind, featureId, from, to }) => ({ kind, featureId, from, to }));
    expect(latest).toHaveLength(2);
    expect(latest).toContainEqual({ kind: "availability", featureId: "members-directory", from: "follow", to: "available" });
    expect(latest).toContainEqual({ kind: "plan", featureId: null, from: "standard", to: "plus" });
    const times = detail.changes.map(({ at }) => Date.parse(at));
    expect(times).toEqual([...times].sort((x, y) => y - x));
    const rows = changes(a);
    expect(rows.filter(({ kind, from, to }) => kind === "plan" && from === "standard" && to === "plus").length).toBeGreaterThan(0);
    const staffName = app.db.select({ name: user.name }).from(user).where(eq(user.email, email("staff"))).get()?.name;
    expect(detail.changes.map(({ by }) => by)).toEqual(detail.changes.map(() => staffName));
    expect(app.db.select().from(community).where(and(eq(community.id, a), eq(community.plan, "plus"))).get()).toBeDefined();
    const summary = staffCommunityListSchema.parse(await (await staffGet("")).json()).communities.find(({ id }) => id === a);
    expect(summary).toMatchObject({ plan: "plus", overrides: 1 });
  });

  it("keeps community B's record separate", async () => {
    expect(changes(b)).toEqual([]);
    await setAccess(b, unavailable, follow);
    expect(changes(b)).toHaveLength(1);
    expect(staffCommunityDetailSchema.parse(await (await staffGet("/" + a)).json()).changes.every(({ id }) => !changes(b).some((row) => row.id === id))).toBe(true);
    expect(changes(a).every((row) => row.communityId === a)).toBe(true);
  });
});
