import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { memberDirectorySchema } from "#members/contracts";
import { memberExtensions } from "#platform/api";
import type { MemberBadgeAsk, MemberLifecycleSource } from "#platform/api";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { community, membership } from "#platform/api/schema";
import { MembersModule } from "./members.module.js";

// What the directory composes from badge and lifecycle sources, with fakes: the real feature is tested in apps/api, on the whole app.
let app: FeatureTestApp;
let communityId: string;
let owner = "";
let ann = "";
let ben = "";
let annMembership = "";
let benMembership = "";
const asked: MemberBadgeAsk[] = [];
const suspensions: string[] = [];
let failSuspension = false;

const lifecycle: MemberLifecycleSource = {
  feature: "available-to-call",
  joined: () => undefined,
  suspended: (_tx, { membershipId }) => {
    if (failSuspension) throw new Error("A lifecycle source failed.");
    suspensions.push(membershipId);
  },
  left: () => undefined,
  accountDeleted: () => undefined,
};

beforeAll(async () => {
  const extensions = memberExtensions({
    blocks: { blockedWith: (_db, _community, memberId) => new Set(memberId === annMembership ? [benMembership] : []) },
    badges: [{ feature: "available-to-call", wearers: (_db, ask) => { asked.push(ask); return new Set(ask.subjectIds); } }],
    lifecycle: [lifecycle],
  });
  app = await openFeatureTestApp((db, auth) => [MembersModule.register(db, auth, { databasePath: join(tmpdir(), "folkstead-members-badges-test.sqlite") }, extensions)]);
  const ownerAccount = app.register("mb-owner@example.test");
  owner = app.signIn("mb-owner@example.test");
  communityId = app.createCommunity(ownerAccount, "Badges");
  annMembership = app.join(communityId, app.register("mb-ann@example.test"), "Ann");
  benMembership = app.join(communityId, app.register("mb-ben@example.test"), "Ben");
  ann = app.signIn("mb-ann@example.test");
  ben = app.signIn("mb-ben@example.test");
});
afterAll(async () => app?.close());

const read = async (path: string, cookie: string) => {
  const response = await app.request("/api/communities/" + communityId + path, { cookie });
  expect(response.status).toBe(200);
  return memberDirectorySchema.parse(await response.json());
};
const setSwitches = (value: object) => app.db.update(community).set({ featureSwitches: JSON.stringify(value) }).where(eq(community.id, communityId)).run();

it("carries no badges, and asks no source, while the badge feature is off", async () => {
  asked.length = 0;
  for (const path of ["/members", "/members/choices"]) {
    const directory = await read(path, owner);
    expect(directory.members).toHaveLength(3);
    expect(directory.members.every(({ badges }) => badges.length === 0)).toBe(true);
  }
  expect(asked).toHaveLength(0);
});

it("labels each badge from the feature record and gives each source only the members the viewer can see, once per request", async () => {
  setSwitches({ "available-to-call": "on" });
  for (const path of ["/members", "/members/choices"]) {
    asked.length = 0;
    const directory = await read(path, ann);
    expect(asked).toHaveLength(1);
    expect(asked[0]?.subjectIds).not.toContain(benMembership);
    expect(directory.members.find(({ membershipId }) => membershipId === benMembership)?.badges).toEqual([]);
    expect(directory.members.find(({ membershipId }) => membershipId === annMembership)?.badges).toEqual([{ feature: "available-to-call", label: "Available to call" }]);
  }
  // A viewer the block source reports nothing for sees every member's badge, themself included.
  expect((await read("/members", ben)).members.every(({ badges }) => badges.length === 1)).toBe(true);
  expect((await read("/members", owner)).members.every(({ badges }) => badges.length === 1)).toBe(true);
});

it("tells the lifecycle sources about a suspension, in the same transaction", async () => {
  const suspend = () => app.request("/api/communities/" + communityId + "/members/" + benMembership + "/access", {
    method: "PATCH", cookie: owner, json: { status: "suspended", expectedAccessVersion: 0 },
  });
  failSuspension = true;
  expect((await suspend()).status).toBe(500);
  expect(app.db.select({ status: membership.status }).from(membership).where(eq(membership.id, benMembership)).get()?.status).toBe("active");
  failSuspension = false;
  expect((await suspend()).status).toBe(200);
  expect(suspensions).toEqual([benMembership]);
});
