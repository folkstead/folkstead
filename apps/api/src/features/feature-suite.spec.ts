import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { featureIds, featureRecords, featureSettingsSchema } from "#contracts/features";
import type { FeatureId, FeatureSwitches } from "#contracts/features";
import { membership } from "#platform/api/schema";
import { addMember, blockBetween, createCommunity, createPerson, setStatus } from "../testing/community-world.js";
import type { Person } from "../testing/community-world.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";
import { featureSuite } from "./feature-suite.js";
import type { FeatureSuiteEntry, SuiteMember, SuiteWorld } from "./feature-suite.js";

// Decision 25: off means 404 and no contribution, nothing crosses communities, blocks and suspension are respected, and the
// combinations (all on, each feature off alone) behave. Every entry in feature-suite.ts runs through every case.
const roles = ["owner", "member", "viewer", "subject", "spare"] as const;
type Role = typeof roles[number];
type Members = Record<Role, SuiteMember>;
interface World extends SuiteWorld { members: Members; records: Map<FeatureId, Record<string, string>> }

const staffEmail = "suite-staff@example.test";
let app: TestApp;
let staff: Person;
const people = new Map<Role, Person>();
afterEach(() => vi.useRealTimers());
beforeAll(async () => {
  app = await openTestApp({ staffEmails: [staffEmail] });
  staff = await createPerson(app, staffEmail);
  for (const role of roles) people.set(role, await createPerson(app, "suite-" + role + "@example.test"));
});
afterAll(async () => app?.close());

const person = (role: Role) => {
  const found = people.get(role);
  if (!found) throw new Error("Missing " + role);
  return found;
};
const choose = (modes: FeatureSwitches): FeatureSwitches => modes;
const allOn = featureIds.reduce<FeatureSwitches>((switches, id) => ({ ...switches, [id]: "on" }), {});
const allOnExcept = (off: FeatureId) => featureIds.reduce<FeatureSwitches>((switches, id) => ({ ...switches, [id]: id === off ? "off" : "on" }), {});

let counter = 0;
/** A community with the given choices where the same five accounts are members, and every contribution set up for every member. */
async function openCommunity(switches: FeatureSwitches, setUp: readonly FeatureSuiteEntry[] = featureSuite): Promise<World> {
  counter += 1;
  const communityId = await createCommunity(app, person("owner"), "Suite " + counter, switches);
  const ownerRow = app.db.select({ id: membership.id }).from(membership).where(eq(membership.communityId, communityId)).get();
  const found = (role: Role, membershipId: string): SuiteMember => ({ ...person(role), membershipId });
  const members: Members = {
    owner: found("owner", ownerRow?.id ?? ""),
    member: found("member", addMember(app, communityId, person("member"), "Member")),
    viewer: found("viewer", addMember(app, communityId, person("viewer"), "Viewer")),
    subject: found("subject", addMember(app, communityId, person("subject"), "Subject")),
    spare: found("spare", addMember(app, communityId, person("spare"), "Spare")),
  };
  const world: World = { app, communityId, members, records: new Map() };
  for (const entry of setUp) for (const role of roles) await entry.contribution?.setUp(world, members[role]);
  for (const entry of setUp) if (entry.records) world.records.set(entry.id, await entry.records(world, members.member));
  return world;
}

/** Staff make the feature unavailable to the community, or let it follow the plan again, through the staff page's own endpoint. */
async function setLocked(world: World, id: FeatureId, locked: boolean) {
  const access = (isLocked: boolean) => ({ plan: "standard", availability: isLocked ? { [id]: "unavailable" } : {} });
  const response = await app.request("/api/staff/communities/" + world.communityId + "/access", {
    method: "PATCH", cookie: staff.cookie, json: { ...access(locked), expected: access(!locked) },
  });
  expect(response.status).toBe(200);
}

/** What the owner's Features page shows for one feature. */
async function ownerSetting(world: World, id: FeatureId) {
  const response = await app.request("/api/communities/" + world.communityId + "/features", { cookie: world.members.owner.cookie });
  expect(response.status).toBe(200);
  return featureSettingsSchema.parse(await response.json()).features.find((setting) => setting.id === id);
}

const recordOf = (id: FeatureId) => {
  const record = featureRecords.find((item) => item.id === id);
  if (!record) throw new Error("Missing feature record " + id);
  return record;
};
/** True when `id` is left out while `other` is off: `other` is above it, or is required by it or by anything above it. */
function dependsOn(id: FeatureId, other: FeatureId): boolean {
  const { parent, requires } = recordOf(id);
  return [...(parent ? [parent] : []), ...requires].some((next) => next === other || dependsOn(next, other));
}
const others = (entry: FeatureSuiteEntry) => featureSuite.filter(({ id }) => id !== entry.id && !dependsOn(id, entry.id));
/** The features above `id`, nearest first. */
function ancestors(id: FeatureId): FeatureId[] {
  const { parent } = recordOf(id);
  return parent ? [parent, ...ancestors(parent)] : [];
}
const entryOf = (id: FeatureId) => {
  const entry = featureSuite.find((item) => item.id === id);
  if (!entry) throw new Error("Missing suite entry " + id);
  return entry;
};

/** The owner switches a feature on the Features page. */
async function setOwnerChoice(world: World, id: FeatureId, mode: "on" | "off") {
  const response = await app.request("/api/communities/" + world.communityId + "/features/" + id, {
    method: "PATCH", cookie: world.members.owner.cookie, json: { mode, expectedMode: mode === "on" ? "off" : "on" },
  });
  expect(response.status).toBe(200);
}

/** A stable, valid operation key for each request, so repeating a create replays it. */
function operationKey(method: string, path: string) {
  const hex = createHash("sha256").update(method + path).digest("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), "4" + hex.slice(13, 16), "8" + hex.slice(17, 20), hex.slice(20, 32)].join("-");
}

/** Calls one of the entry's endpoints as the member. */
async function callEndpoint(world: World, entry: FeatureSuiteEntry, endpoint: FeatureSuiteEntry["endpoints"][number]) {
  const member = world.members.member;
  const where = { communityId: world.communityId, memberId: member.membershipId, records: world.records.get(entry.id) ?? {} };
  const path = endpoint.path(where);
  const headers: Record<string, string> = { "idempotency-key": operationKey(endpoint.method, path) };
  const json = endpoint.jsonFrom ? endpoint.jsonFrom(where) : endpoint.json;
  const response = endpoint.upload
    ? await app.request(path, { method: endpoint.method, cookie: member.cookie, headers: { ...headers, "content-type": endpoint.upload.contentType }, body: await endpoint.upload.bytes() })
    : await app.request(path, { method: endpoint.method, cookie: member.cookie, headers, ...(json ? { json } : {}) });
  return { response, path };
}

/** The contribution is read at its own moment. */
function atContributionTime(entry: FeatureSuiteEntry) {
  vi.useRealTimers();
  if (entry.contribution?.at) vi.useFakeTimers({ toFake: ["Date"], now: entry.contribution.at });
}

/** `itself` when the entry's own switch is off or locked, and `above` when a feature above it or one it requires is. */
async function expectOff(world: World, entry: FeatureSuiteEntry, cause: "itself" | "above" = "itself") {
  atContributionTime(entry);
  const { viewer, subject } = world.members;
  if (entry.effect) expect(await entry.effect(world, world.members.owner), entry.id + " does nothing").toBe(false);
  if (entry.contribution) {
    const shown = await entry.contribution.seenOn(world, viewer, subject);
    expect(shown.length).toBeGreaterThan(0);
    for (const answer of shown) expect(answer, entry.id + " is not shown").toBe(false);
  }
  for (const endpoint of entry.endpoints) {
    const { response, path } = await callEndpoint(world, entry, endpoint);
    expect(response.status, entry.id + " " + endpoint.method + " " + path).toBe(404);
    expect(await response.json()).toMatchObject({ code: (cause === "itself" ? endpoint.ownOffCode : undefined) ?? endpoint.offCode ?? "COMMUNITY_NOT_FOUND" });
  }
}

async function expectOn(world: World, entry: FeatureSuiteEntry) {
  atContributionTime(entry);
  const { viewer, subject } = world.members;
  if (entry.effect) expect(await entry.effect(world, world.members.owner), entry.id + " does its work").toBe(true);
  if (entry.contribution) {
    const shown = await entry.contribution.seenOn(world, viewer, subject);
    expect(shown.length).toBeGreaterThan(0);
    for (const answer of shown) expect(answer, entry.id + " is shown").toBe(true);
  }
  for (const endpoint of entry.endpoints) {
    const { response, path } = await callEndpoint(world, entry, endpoint);
    expect(response.status, entry.id + " " + endpoint.method + " " + path).toBe(endpoint.status ?? 200);
  }
}

const hidden = async (entry: FeatureSuiteEntry, world: World, viewer: SuiteMember, subject: SuiteMember) =>
  (await entry.contribution?.seenOn(world, viewer, subject) ?? []).every((answer) => !answer);
const visible = async (entry: FeatureSuiteEntry, world: World, viewer: SuiteMember, subject: SuiteMember) => {
  const answers = await entry.contribution?.seenOn(world, viewer, subject) ?? [];
  return answers.length > 0 && answers.every(Boolean);
};

it("has an entry for every feature, once, and each one checks something", () => {
  expect(featureSuite.map(({ id }) => id).sort()).toEqual([...featureIds].sort());
  for (const entry of featureSuite) expect(entry.endpoints.length > 0 || entry.effect !== undefined || entry.contribution !== undefined, entry.id).toBe(true);
});

// Decision 17: a feature is left out while one it requires is off, keeps its own choice, and returns with it.
describe.each(featureRecords.flatMap(({ id, requires }) => requires.map((required) => ({ id, required }))))("$id requires $required", ({ id, required }) => {
  it("is off while the required feature is off or locked, keeps the owner's choice, and returns with it", async () => {
    const entry = entryOf(id);
    const world = await openCommunity(allOn);
    await expectOn(world, entry);
    await setOwnerChoice(world, required, "off");
    await expectOff(world, entry, "above");
    expect(await ownerSetting(world, id)).toMatchObject({ mode: "on" });
    await setOwnerChoice(world, required, "on");
    await expectOn(world, entry);
    await setLocked(world, required, true);
    await expectOff(world, entry, "above");
    expect(await ownerSetting(world, id)).toMatchObject({ mode: "on" });
    await setLocked(world, required, false);
    await expectOn(world, entry);
  });
});

// Decision 3: a child is hidden while any feature above it is off, keeps its own choice, and returns with it, however deep.
describe.each(featureSuite.flatMap((entry) => ancestors(entry.id).map((ancestor) => ({ id: entry.id, ancestor }))))("$id beneath $ancestor", ({ id, ancestor }) => {
  it("is off while the feature above it is off, keeps the owner's choice, and returns with it", async () => {
    const entry = entryOf(id);
    const world = await openCommunity(allOn);
    await setOwnerChoice(world, ancestor, "off");
    await expectOff(world, entry, "above");
    for (const between of ancestors(id).filter((above) => above !== ancestor && !ancestors(ancestor).includes(above))) {
      expect(await ownerSetting(world, between)).toMatchObject({ mode: "on" });
    }
    expect(await ownerSetting(world, id)).toMatchObject({ mode: "on" });
    await setOwnerChoice(world, ancestor, "on");
    await expectOn(world, entry);
  });
});

describe.each(featureSuite)("$id", (entry) => {
  it("answers 404 from its endpoints and contributes nothing while off", async () => {
    await expectOff(await openCommunity(choose({ [entry.id]: "off" })), entry);
  });

  it("answers 404 and contributes nothing while staff have made it unavailable, keeps the owner's choice, and returns intact when unlocked", async () => {
    const world = await openCommunity(allOn);
    await setLocked(world, entry.id, true);
    await expectOff(world, entry);
    expect(await ownerSetting(world, entry.id)).toMatchObject({ mode: "on" });
    for (const other of others(entry)) await expectOn(world, other);
    await setLocked(world, entry.id, false);
    expect(await ownerSetting(world, entry.id)).toMatchObject({ mode: "on" });
    await expectOn(world, entry);
  });

  it("is locked whatever the owner chose, and the other community is unaffected", async () => {
    const locked = await openCommunity(choose({ [entry.id]: "off" }));
    const other = await openCommunity(choose({ [entry.id]: "on" }));
    await setLocked(locked, entry.id, true);
    await expectOff(locked, entry);
    expect(await ownerSetting(locked, entry.id)).toMatchObject({ mode: "off" });
    await expectOn(other, entry);
  });

  it("answers its endpoints and contributes while on", async () => {
    await expectOn(await openCommunity(choose({ [entry.id]: "on" })), entry);
  });

  it("is off alone while every other feature is on, and on with all of them on", async () => {
    await expectOn(await openCommunity(allOn), entry);
    await expectOff(await openCommunity(allOnExcept(entry.id)), entry);
  });

  it("leaves every other feature on when it is the only one off", async () => {
    const world = await openCommunity(allOnExcept(entry.id));
    for (const other of others(entry)) await expectOn(world, other);
  });

  it("does not cross communities: one member in two, with different switches", async () => {
    const on = await openCommunity(choose({ [entry.id]: "on" }));
    const off = await openCommunity(choose({ [entry.id]: "off" }));
    await expectOn(on, entry);
    await expectOff(off, entry);
    const swapped = [await openCommunity(choose({ [entry.id]: "off" })), await openCommunity(choose({ [entry.id]: "on" }))] as const;
    await expectOff(swapped[0], entry);
    await expectOn(swapped[1], entry);
  });

  it.runIf(entry.contribution !== undefined)("contributes only in the community where the member set it up", async () => {
    const withSetUp = await openCommunity(choose({ [entry.id]: "on" }));
    const without = await openCommunity(choose({ [entry.id]: "on" }), featureSuite.filter(({ id }) => id !== entry.id));
    atContributionTime(entry);
    expect(await visible(entry, withSetUp, withSetUp.members.viewer, withSetUp.members.subject)).toBe(true);
    expect(await hidden(entry, without, without.members.viewer, without.members.subject)).toBe(true);
  });

  it.runIf(entry.contribution !== undefined)("respects a block in either direction, and suspension", async () => {
    const world = await openCommunity(choose({ [entry.id]: "on" }));
    const { viewer, subject, member, spare, owner } = world.members;
    atContributionTime(entry);
    expect(await visible(entry, world, viewer, subject)).toBe(true);
    blockBetween(app, world.communityId, viewer.membershipId, subject.membershipId, subject.membershipId);
    blockBetween(app, world.communityId, member.membershipId, spare.membershipId, member.membershipId);
    for (const [first, second] of [[viewer, subject], [subject, viewer], [member, spare], [spare, member]] as const) {
      expect(await hidden(entry, world, first, second), "blocked pair").toBe(true);
    }
    // A third member still sees them, and each sees themself.
    expect(await visible(entry, world, owner, subject)).toBe(true);
    expect(await visible(entry, world, owner, spare)).toBe(true);
    expect(await visible(entry, world, subject, subject)).toBe(true);
    expect(await visible(entry, world, viewer, viewer)).toBe(true);

    setStatus(app, subject.membershipId, "suspended");
    expect(await hidden(entry, world, owner, subject), "a suspended member").toBe(true);
    expect(await visible(entry, world, owner, spare), "an active member").toBe(true);
  });
});
