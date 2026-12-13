import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { membership } from "#platform/api/schema";
import { sharedMemberProfileSchema } from "#profile-dates/contracts";
import { accountUsualTimes, availableToCall } from "#usual-times/api";
import { ProfileDatesModule } from "./profile-dates.module.js";

let app: FeatureTestApp;
let communityId: string;
let otherCommunityId: string;
const cookies = new Map<string, string>();
const ids = new Map<string, string>();
const otherIds = new Map<string, string>();
const monday = (hour: string) => new Date("2026-12-14T" + hour + ":00:00Z");
const id = (name: string) => ids.get(name) ?? "";

async function profile(viewer: string, subject: string, community = communityId, subjectId = id(subject)) {
  const response = await app.request("/api/communities/" + community + "/members/" + subjectId + "/profile", { cookie: cookies.get(viewer) ?? "" });
  return response;
}
async function badge(viewer: string, subject: string, community = communityId, subjectId = id(subject)) {
  const response = await profile(viewer, subject, community, subjectId);
  expect(response.status).toBe(200);
  return sharedMemberProfileSchema.parse(await response.json()).availableToCall;
}

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => [ProfileDatesModule.register(db, auth)]);
  const accounts = new Map<string, string>();
  for (const name of ["owner", "ann", "ben", "cat"]) {
    accounts.set(name, app.register("pac-" + name + "@example.test"));
    cookies.set(name, app.signIn("pac-" + name + "@example.test"));
  }
  communityId = app.createCommunity(accounts.get("owner") ?? "", "Profile badge");
  otherCommunityId = app.createCommunity(accounts.get("owner") ?? "", "Profile badge elsewhere");
  for (const name of ["ann", "ben", "cat"]) ids.set(name, app.join(communityId, accounts.get(name) ?? "", name));
  otherIds.set("ann", app.join(otherCommunityId, accounts.get("ann") ?? "", "Ann elsewhere"));
  const values = { slots: JSON.stringify([{ day: "mon", part: "afternoon" }]), timeZone: "UTC", checkedAt: new Date() };
  app.db.insert(accountUsualTimes).values({ accountId: accounts.get("ann") ?? "", ...values }).run();
  app.db.insert(availableToCall).values({ communityId, membershipId: id("ann"), createdAt: new Date() }).run();
});
afterEach(() => vi.useRealTimers());
afterAll(async () => app?.close());

it("shows the badge on a profile only inside the member's cell and only for the community they opted in", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: monday("13") });
  expect(await badge("ben", "ann")).toBe(true);
  expect(await badge("ann", "ann")).toBe(true);
  expect(await badge("ben", "cat")).toBe(false);
  expect(await badge("ann", "ann", otherCommunityId, otherIds.get("ann") ?? "")).toBe(false);
  vi.setSystemTime(monday("11"));
  expect(await badge("ben", "ann")).toBe(false);
});

it("gives a suspended viewer no profile and shows no profile for a suspended member", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: monday("13") });
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, id("cat"))).run();
  expect((await profile("cat", "ann")).status).toBe(404);
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, id("ann"))).run();
  expect((await profile("ben", "ann")).status).toBe(404);
});
