import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { membership } from "#platform/api/schema";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import type { UsualTimeSlot } from "#usual-times/contracts";
import { availableToCallBadge, availableToCallLifecycle, usualSlotAt } from "./available-to-call.js";
import { accountUsualTimes, availableToCall } from "./schema.js";
import { UsualTimesModule } from "./usual-times.module.js";

const slotAt = (iso: string, zone: string) => usualSlotAt(new Date(iso), zone);

it("splits the day at noon and 5 pm", () => {
  const cases: [string, UsualTimeSlot][] = [
    ["2026-12-14T00:00:00Z", { day: "mon", part: "morning" }],
    ["2026-12-14T11:59:00Z", { day: "mon", part: "morning" }],
    ["2026-12-14T12:00:00Z", { day: "mon", part: "afternoon" }],
    ["2026-12-14T16:59:00Z", { day: "mon", part: "afternoon" }],
    ["2026-12-14T17:00:00Z", { day: "mon", part: "evening" }],
    ["2026-12-14T23:59:00Z", { day: "mon", part: "evening" }],
    ["2026-12-13T23:59:00Z", { day: "sun", part: "evening" }],
  ];
  for (const [iso, expected] of cases) expect(slotAt(iso, "UTC")).toEqual(expected);
});

it("reads the day and part in the member's own zone", () => {
  const instant = "2026-12-14T02:00:00Z";
  expect(slotAt(instant, "America/Los_Angeles")).toEqual({ day: "sun", part: "evening" });
  expect(slotAt(instant, "Asia/Tokyo")).toEqual({ day: "mon", part: "morning" });
  expect(slotAt("2026-12-14T06:29:00Z", "Asia/Kolkata")).toEqual({ day: "mon", part: "morning" });
  expect(slotAt("2026-12-14T06:30:00Z", "Asia/Kolkata")).toEqual({ day: "mon", part: "afternoon" });
});

it("follows daylight saving time", () => {
  expect(slotAt("2026-03-07T16:59:00Z", "America/New_York")).toEqual({ day: "sat", part: "morning" });
  expect(slotAt("2026-03-07T17:00:00Z", "America/New_York")).toEqual({ day: "sat", part: "afternoon" });
  expect(slotAt("2026-03-08T15:59:00Z", "America/New_York")).toEqual({ day: "sun", part: "morning" });
  expect(slotAt("2026-03-08T16:00:00Z", "America/New_York")).toEqual({ day: "sun", part: "afternoon" });
});

it("has no cell for an invalid zone and never throws", () => {
  for (const zone of ["Not/AZone", "", "mars", "UTC+99"]) expect(slotAt("2026-12-14T12:00:00Z", zone)).toBeNull();
});

// Monday 12:00 UTC is Monday afternoon in UTC.
const monday = new Date("2026-12-14T12:00:00Z");
const grid = (...slots: UsualTimeSlot[]) => JSON.stringify(slots);
const monAfternoon: UsualTimeSlot = { day: "mon", part: "afternoon" };

let app: FeatureTestApp;
let communityId: string;
let otherCommunityId: string;
const members = new Map<string, string>();
const accounts = new Map<string, string>();
const member = (name: string) => {
  const id = members.get(name);
  if (!id) throw new Error("Missing member " + name);
  return id;
};
const wearers = (now: Date, ...subjects: string[]) =>
  availableToCallBadge.wearers(app.db, { communityId, viewerId: member("viewer"), subjectIds: subjects.map(member), now });
const ids = (...subjects: string[]) => wearers(monday, ...subjects);
const everyone = ["viewer", "ready", "off", "elsewhere", "nozone", "empty", "badzone", "leaver", "keeper"];

function ready(name: string, extra: { slots?: string; timeZone?: string | null; on?: boolean } = {}) {
  const accountId = accounts.get(name);
  if (!accountId) throw new Error("Missing account " + name);
  const values = { slots: extra.slots ?? grid(monAfternoon), timeZone: extra.timeZone === undefined ? "UTC" : extra.timeZone, checkedAt: new Date() };
  app.db.insert(accountUsualTimes).values({ accountId, ...values }).onConflictDoUpdate({ target: accountUsualTimes.accountId, set: values }).run();
  if (extra.on !== false) app.db.insert(availableToCall).values({ communityId, membershipId: member(name), createdAt: new Date() }).run();
}

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => [UsualTimesModule.register(db, auth)]);
  const owner = app.register("rule-owner@example.test");
  communityId = app.createCommunity(owner, "Rule");
  otherCommunityId = app.createCommunity(owner, "Rule elsewhere");
  for (const name of everyone) {
    const account = app.register("rule-" + name + "@example.test");
    accounts.set(name, account);
    members.set(name, app.join(communityId, account, name));
  }
  ready("ready");
  ready("off", { on: false });
  ready("elsewhere", { on: false });
  app.db.insert(availableToCall).values({ communityId: otherCommunityId, membershipId: app.join(otherCommunityId, accounts.get("elsewhere") ?? "", "elsewhere"), createdAt: new Date() }).run();
  ready("nozone", { timeZone: null });
  ready("empty", { slots: "[]" });
  ready("badzone", { timeZone: "Not/AZone" });
  ready("leaver");
  ready("keeper");
  ready("viewer", { slots: grid({ day: "tue", part: "morning" }) });
});
afterAll(async () => app?.close());

it("lists a subject only while its cell is current", () => {
  expect(ids("ready")).toEqual(new Set([member("ready")]));
  expect(wearers(new Date("2026-12-14T17:00:00Z"), "ready")).toEqual(new Set());
  expect(wearers(new Date("2026-12-15T12:00:00Z"), "ready")).toEqual(new Set());
});

it("leaves out members who are not opted in here, lack a zone or grid, or have an unusable zone", () => {
  expect(ids("off", "elsewhere", "nozone", "empty", "badzone")).toEqual(new Set());
  expect(ids()).toEqual(new Set());
});

it("answers a whole batch from the subjects given, including the viewer's own", () => {
  expect(ids("ready", "viewer", "off", "keeper")).toEqual(new Set([member("ready"), member("keeper")]));
  expect(ids("viewer")).toEqual(new Set());
});

const optedIn = (name: string, id = communityId) => app.db.select().from(availableToCall)
  .where(and(eq(availableToCall.communityId, id), eq(availableToCall.membershipId, member(name)))).all().length === 1;

it("keeps the choice of a suspended member", () => {
  app.db.transaction((tx) => availableToCallLifecycle.suspended(tx, { communityId, membershipId: member("keeper") }));
  expect(optedIn("keeper")).toBe(true);
});

it("removes the choice for the community a member left, and only that one", () => {
  const elsewhere = app.join(otherCommunityId, accounts.get("leaver") ?? "", "leaver elsewhere");
  app.db.insert(availableToCall).values({ communityId: otherCommunityId, membershipId: elsewhere, createdAt: new Date() }).run();
  app.db.transaction((tx) => availableToCallLifecycle.left(tx, { communityId, membershipId: member("leaver") }));
  expect(optedIn("leaver")).toBe(false);
  expect(app.db.select().from(availableToCall).where(eq(availableToCall.membershipId, elsewhere)).all()).toHaveLength(1);
  expect(optedIn("keeper")).toBe(true);
});

it("removes the choice in every community when the account is deleted, and nobody else's", () => {
  const account = accounts.get("elsewhere") ?? "";
  const here = member("elsewhere");
  app.db.insert(availableToCall).values({ communityId, membershipId: here, createdAt: new Date() }).run();
  app.db.transaction((tx) => availableToCallLifecycle.accountDeleted(tx, account));
  const rows = app.db.select({ id: availableToCall.membershipId }).from(availableToCall).all().map(({ id }) => id);
  expect(rows).not.toContain(here);
  expect(app.db.select().from(membership).innerJoin(availableToCall, eq(availableToCall.membershipId, membership.id))
    .where(eq(membership.accountId, account)).all()).toHaveLength(0);
  expect(rows).toContain(member("keeper"));
});
