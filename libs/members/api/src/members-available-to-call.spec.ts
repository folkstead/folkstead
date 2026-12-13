import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { memberDirectorySchema } from "#members/contracts";
import { ProfileDatesModule } from "#profile-dates/api";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { membership } from "#platform/api/schema";
import { accountUsualTimes, availableToCall } from "#usual-times/api";
import { MembersModule } from "./members.module.js";

let app: FeatureTestApp;
let communityId: string;
let otherCommunityId: string;
const cookies = new Map<string, string>();
const ids = new Map<string, string>();
const monday = (hour: string) => new Date("2026-12-14T" + hour + ":00:00Z");
const id = (name: string) => ids.get(name) ?? "";

async function directory(name: string, community = communityId) {
  const response = await app.request("/api/communities/" + community + "/members", { cookie: cookies.get(name) ?? "" });
  expect(response.status).toBe(200);
  return new Map(memberDirectorySchema.parse(await response.json()).members.map((entry) => [entry.membershipId, entry.availableToCall]));
}

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => [MembersModule.register(db, auth, { databasePath: join(tmpdir(), "folkstead-members-available-test.sqlite") }), ProfileDatesModule.register(db, auth)]);
  const accounts = new Map<string, string>();
  for (const name of ["owner", "ann", "ben", "cat", "off"]) {
    accounts.set(name, app.register("mac-" + name + "@example.test"));
    cookies.set(name, app.signIn("mac-" + name + "@example.test"));
  }
  communityId = app.createCommunity(accounts.get("owner") ?? "", "Badge");
  otherCommunityId = app.createCommunity(accounts.get("owner") ?? "", "Badge elsewhere");
  ids.set("owner", app.db.select({ id: membership.id }).from(membership).where(eq(membership.communityId, communityId)).get()?.id ?? "");
  for (const name of ["ann", "ben", "cat", "off"]) ids.set(name, app.join(communityId, accounts.get(name) ?? "", name));
  app.join(otherCommunityId, accounts.get("ann") ?? "", "Ann elsewhere");
  for (const name of ["ann", "ben", "cat"]) {
    const values = { slots: JSON.stringify([{ day: "mon", part: "afternoon" }]), timeZone: "UTC", checkedAt: new Date() };
    app.db.insert(accountUsualTimes).values({ accountId: accounts.get(name) ?? "", ...values }).run();
    app.db.insert(availableToCall).values({ communityId, membershipId: id(name), createdAt: new Date() }).run();
  }
  // Ann is on only here; in the other community she never opted in.
});
afterEach(() => vi.useRealTimers());
afterAll(async () => app?.close());

it("shows the badge only inside the member's usual cell and to those who may see it", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: monday("13") });
  const inside = await directory("owner");
  expect([...inside]).toEqual(expect.arrayContaining([[id("ann"), true], [id("ben"), true], [id("off"), false], [id("owner"), false]]));
  const elsewhere = await directory("ann", otherCommunityId);
  expect(elsewhere.size).toBe(2);
  expect([...elsewhere.values()]).toEqual([false, false]);
  vi.setSystemTime(monday("17"));
  expect((await directory("owner")).get(id("ann"))).toBe(false);
  vi.setSystemTime(monday("13"));
  expect((await directory("ann")).get(id("ann"))).toBe(true);
});

it("leaves out suspended members and gives them no directory", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: monday("13") });
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, id("cat"))).run();
  expect((await directory("owner")).has(id("cat"))).toBe(false);
  const response = await app.request("/api/communities/" + communityId + "/members", { cookie: cookies.get("cat") ?? "" });
  expect(response.status).toBe(404);
});
