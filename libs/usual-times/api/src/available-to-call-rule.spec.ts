import { afterAll, beforeAll, expect, it } from "vitest";
import { directBlock, directConversation } from "#direct-messages/api";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import type { UsualTimeSlot } from "#usual-times/contracts";
import { availableToCallIds, usualSlotAt } from "./available-to-call.js";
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
const ids = (viewer: string, ...subjects: string[]) =>
  availableToCallIds(app.db, { communityId, viewerId: member(viewer), subjectIds: subjects.map(member), now: monday });
const everyone = ["viewer", "ready", "off", "elsewhere", "nozone", "empty", "blocker", "blocked", "third", "badzone"];

function ready(name: string, extra: { slots?: string; timeZone?: string | null; on?: boolean } = {}) {
  const accountId = accounts.get(name);
  if (!accountId) throw new Error("Missing account " + name);
  const values = { slots: extra.slots ?? grid(monAfternoon), timeZone: extra.timeZone === undefined ? "UTC" : extra.timeZone, checkedAt: new Date() };
  app.db.insert(accountUsualTimes).values({ accountId, ...values }).onConflictDoUpdate({ target: accountUsualTimes.accountId, set: values }).run();
  if (extra.on !== false) app.db.insert(availableToCall).values({ communityId, membershipId: member(name), createdAt: new Date() }).run();
}

function block(first: string, second: string, blocker: string) {
  const [low, high] = member(first) < member(second) ? [member(first), member(second)] : [member(second), member(first)];
  const id = crypto.randomUUID();
  app.db.insert(directConversation).values({
    id, communityId, lowMemberId: low, highMemberId: high, createdById: low, createOperationKey: id, createFingerprint: id, createdAt: new Date(), lastActivityAt: new Date(),
  }).run();
  app.db.insert(directBlock).values({ communityId, conversationId: id, blockerId: member(blocker), createdAt: new Date() }).run();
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
  ready("blocker");
  ready("blocked");
  ready("third");
  ready("viewer", { slots: grid({ day: "tue", part: "morning" }) });
  block("viewer", "blocker", "blocker");
  block("blocked", "viewer", "viewer");
});
afterAll(async () => app?.close());

it("lists a subject only while its cell is current", () => {
  expect(ids("third", "ready")).toEqual(new Set([member("ready")]));
  expect(availableToCallIds(app.db, { communityId, viewerId: member("third"), subjectIds: [member("ready")], now: new Date("2026-12-14T17:00:00Z") })).toEqual(new Set());
  expect(availableToCallIds(app.db, { communityId, viewerId: member("third"), subjectIds: [member("ready")], now: new Date("2026-12-15T12:00:00Z") })).toEqual(new Set());
});

it("leaves out members who are not opted in here, lack a zone or grid, or have an unusable zone", () => {
  expect(ids("third", "off", "elsewhere", "nozone", "empty", "badzone")).toEqual(new Set());
  expect(availableToCallIds(app.db, { communityId, viewerId: member("third"), subjectIds: [], now: monday })).toEqual(new Set());
});

it("hides the badge both ways under a block but not from a third member", () => {
  expect(ids("viewer", "blocker", "blocked", "ready")).toEqual(new Set([member("ready")]));
  expect(ids("blocker", "viewer")).toEqual(new Set());
  expect(ids("blocked", "viewer")).toEqual(new Set());
  expect(ids("third", "blocker", "blocked")).toEqual(new Set([member("blocker"), member("blocked")]));
});

it("shows members their own badge", () => {
  expect(ids("ready", "ready")).toEqual(new Set([member("ready")]));
  expect(ids("blocker", "blocker")).toEqual(new Set([member("blocker")]));
});
