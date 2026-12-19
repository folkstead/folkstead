import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { activeCommunityAccount, findActivePlatformAccount, placeholderEmail } from "#platform/api";
import { community, membership, passkey, user } from "#platform/api/schema";
import { openDatabase } from "../db/database.js";
import { account, pushJob, session, verification, virtueCrewIdentity } from "../db/schema.js";
import { importIdentities } from "./import-identities.js";
import { crewDemoFixture, fixtureInstant, identityFixture } from "./synthetic-fixtures.js";
import type { SyntheticMember } from "./synthetic-fixtures.js";

let storage: ReturnType<typeof openDatabase>;
beforeEach(() => { storage = openDatabase(":memory:"); });
afterEach(() => storage.close());

const emptyDestination = { communities: 0, accounts: 0, memberships: 0, mappings: 0, credentials: 0, sessions: 0 };
const importedDestination = { ...emptyDestination, communities: 1, accounts: 4, memberships: 4, mappings: 4 };

function state() {
  return {
    communities: storage.db.select().from(community).all(),
    accounts: storage.db.select().from(user).all(),
    memberships: storage.db.select().from(membership).all(),
    mappings: storage.db.select().from(virtueCrewIdentity).all(),
    credentials: storage.db.select().from(account).all(),
    passkeys: storage.db.select().from(passkey).all(),
    sessions: storage.db.select().from(session).all(),
    verifications: storage.db.select().from(verification).all(),
    pushJobs: storage.db.select().from(pushJob).all(),
  };
}

function totalWrites() {
  const result: unknown = storage.db.$client.prepare("select total_changes()").pluck().get();
  if (typeof result !== "number") throw new Error("Expected the database write count");
  return result;
}

function committedId(report: ReturnType<typeof importIdentities>) {
  expect(report.outcome).toBe("committed");
  if (!report.communityId) throw new Error("Expected a committed community ID");
  return report.communityId;
}

function fixtureWithMember(id: number, changes: Partial<SyntheticMember>) {
  const source = identityFixture();
  return { ...source, members: source.members.map((member) => member.id === id ? { ...member, ...changes } : member) };
}

it("imports one owner with separate staged accounts and community memberships", () => {
  const before = totalWrites();
  const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected fetch"));
  const connect = vi.spyOn(Socket.prototype, "connect").mockImplementation(() => { throw new Error("Unexpected socket connection"); });
  const timeout = vi.spyOn(globalThis, "setTimeout");
  const interval = vi.spyOn(globalThis, "setInterval");
  let report: ReturnType<typeof importIdentities>;
  try {
    report = importIdentities(storage.db, identityFixture(), "commit");
    expect(fetch).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
    expect(timeout).not.toHaveBeenCalled();
    expect(interval).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks();
  }
  const id = committedId(report);
  expect(report.destination).toEqual(importedDestination);
  expect(totalWrites() - before).toBe(13);
  const actual = state();
  expect(actual.communities.map(({ id, theme }) => ({ id, theme }))).toEqual([{ id, theme: "amber" }]);
  expect(actual.accounts).toHaveLength(4);
  expect(actual.memberships.map(({ lastActiveOn }) => lastActiveOn)).toEqual([null, null, null, null]);
  for (const imported of actual.accounts) {
    expect(imported).toMatchObject({ status: "staged", email: placeholderEmail(imported.id), emailVerified: false, emailFree: false, createdAt: fixtureInstant });
    expect(findActivePlatformAccount(storage.db, imported.id)).toBeUndefined();
    const access = storage.db.select({ id: membership.id }).from(membership)
      .innerJoin(user, eq(user.id, membership.accountId)).where(activeCommunityAccount(imported.id)).get();
    expect(access).toBeUndefined();
  }
  const mapped = storage.db.select({ sourceId: virtueCrewIdentity.sourceId, role: membership.role,
    status: membership.status, id: membership.id, accountId: membership.accountId })
    .from(virtueCrewIdentity).innerJoin(membership, eq(virtueCrewIdentity.membershipId, membership.id))
    .where(and(eq(virtueCrewIdentity.communityId, id), eq(virtueCrewIdentity.sourceKind, "member")))
    .orderBy(virtueCrewIdentity.sourceId).all();
  expect(mapped.map(({ sourceId, role, status }) => [sourceId, role, status])).toEqual([
    [1, "owner", "active"], [4, "admin", "suspended"], [7, "admin", "active"], [10, "member", "active"],
  ]);
  expect(new Set(mapped.flatMap(({ id, accountId }) => [id, accountId])).size).toBe(8);
  expect(actual).toMatchObject({ credentials: [], passkeys: [], sessions: [], verifications: [], pushJobs: [] });
});

it("reserves canonical legacy-compatible usernames in the account index", () => {
  const fixture = fixtureWithMember(4, { username: " Ｍ－７ " });
  const longest = "a".repeat(31) + "-";
  const source = { ...fixture, members: fixture.members.map((member) => member.id === 7 ? { ...member, username: longest.toUpperCase() } : member) };
  const db = storage.db;
  const report = importIdentities(db, source, "commit");
  const id = committedId(report);
  const imported = db.select({ id: user.id, username: user.username }).from(user)
    .innerJoin(membership, eq(user.id, membership.accountId))
    .innerJoin(virtueCrewIdentity, eq(virtueCrewIdentity.membershipId, membership.id))
    .where(eq(virtueCrewIdentity.communityId, id)).orderBy(virtueCrewIdentity.sourceId).all();
  expect(imported.map(({ username }) => username)).toEqual(["first-1", "m-7", longest, "first-10"]);
  expect(imported.map(({ id }) => findActivePlatformAccount(db, id))).toEqual([undefined, undefined, undefined, undefined]);
  expect(() => db.insert(user).values({ id: "later-account", name: "Later fixture", username: "m-7", email: "later@example.test",
    createdAt: fixtureInstant, updatedAt: fixtureInstant }).run()).toThrow(/UNIQUE constraint failed: user\.username/);
  for (const privateValue of ["Ｍ－７", "m-7", longest]) expect(JSON.stringify(report)).not.toContain(privateValue);
});

it("reconciles mapped, omitted, and deferred counts without reporting identity values", () => {
  const source = identityFixture();
  const report = importIdentities(storage.db, source, "commit");
  expect(report).toMatchObject({
    outcome: "committed", checkedDestination: importedDestination, destination: importedDestination, issues: [],
    counts: {
      members: { source: 4, mapped: 4, omitted: 0, unresolved: 0 },
      passwords: { source: 2, mapped: 0, omitted: 2, unresolved: 0 },
      googleLinks: { source: 1, mapped: 0, omitted: 1, unresolved: 0 },
      terms: { source: 1, mapped: 0, omitted: 1, unresolved: 0 },
      sessions: { source: 1, mapped: 0, omitted: 1, unresolved: 0 },
      accessLinks: { source: 1, mapped: 0, omitted: 1, unresolved: 0 },
      weeklySchedules: { source: 1, mapped: 0, omitted: 0, unresolved: 1 },
      datedSchedules: { source: 1, mapped: 0, omitted: 0, unresolved: 1 },
      scheduleExceptions: { source: 0, mapped: 0, omitted: 0, unresolved: 0 },
    },
  });
  for (const value of [source.name, source.slug, ...source.members.flatMap((row) => [row.username, row.displayName, row.email, row.googleSubject])]) {
    if (value !== null) expect(JSON.stringify(report)).not.toContain(value);
  }
});

it("refuses the pinned scenario shape with no operator and reports unresolved schedules", () => {
  const before = totalWrites();
  const report = importIdentities(storage.db, crewDemoFixture(), "commit");
  expect(report).toMatchObject({
    outcome: "refused", issues: [{ reason: "missing-operator" }], destination: emptyDestination,
    counts: {
      members: { source: 20, mapped: 0, omitted: 0, unresolved: 20 },
      weeklySchedules: { source: 35, mapped: 0, omitted: 0, unresolved: 35 },
      datedSchedules: { source: 5, mapped: 0, omitted: 0, unresolved: 5 },
      scheduleExceptions: { source: 2, mapped: 0, omitted: 0, unresolved: 2 },
    },
  });
  expect(totalWrites()).toBe(before);
});

it.each([
  { id: 7, changes: { operator: true }, reason: "multiple-operators" },
  { id: 1, changes: { active: false }, reason: "invalid-operator" },
  { id: 10, changes: { id: 4 }, reason: "duplicate-member-id" },
  { id: 10, changes: { username: " ＦＩＲＳＴ－４ " }, reason: "username-collision" },
  { id: 10, changes: { email: " FIRST-4@EXAMPLE.TEST " }, reason: "email-collision" },
  { id: 7, changes: { googleSubject: "synthetic-first-subject" }, reason: "google-subject-collision" },
  { id: 10, changes: { displayName: "Ｓynthetic  MEMBER  4" }, reason: "display-name-collision" },
])("refuses $reason before writing", ({ id, changes, reason }) => {
  const before = totalWrites();
  const report = importIdentities(storage.db, fixtureWithMember(id, changes), "commit");
  expect(report).toMatchObject({ outcome: "refused", destination: emptyDestination });
  expect(report.issues).toContainEqual(expect.objectContaining({ reason }));
  expect(totalWrites()).toBe(before);
});

it("refuses dangling references even in omitted and deferred source rows", () => {
  const source = identityFixture();
  const before = totalWrites();
  const report = importIdentities(storage.db, { ...source, references: [
    { id: 8, kind: "accessLinks", memberIds: [1, 99] },
    { id: 8, kind: "weeklySchedules", memberIds: [99] },
  ] }, "commit");
  expect(report.issues).toEqual([
    { reason: "dangling-member-reference", source: { kind: "accessLinks", id: 8 } },
    { reason: "dangling-member-reference", source: { kind: "weeklySchedules", id: 8 } },
  ]);
  expect(report.counts.accessLinks).toEqual({ source: 1, mapped: 0, omitted: 0, unresolved: 1 });
  expect(report.destination).toEqual(emptyDestination);
  expect(totalWrites()).toBe(before);
});

it("reconciles both copies of a duplicated source reference as unresolved", () => {
  const source = identityFixture();
  const report = importIdentities(storage.db, { ...source, references: [
    { id: 8, kind: "sessions", memberIds: [1] },
    { id: 8, kind: "sessions", memberIds: [4] },
    { id: 9, kind: "sessions", memberIds: [4] },
  ] }, "commit");
  expect(report.issues).toEqual([{ reason: "duplicate-reference", source: { kind: "sessions", id: 8 } }]);
  expect(report.counts.sessions).toEqual({ source: 3, mapped: 0, omitted: 1, unresolved: 2 });
  expect(report.destination).toEqual(emptyDestination);
});

it("refuses existing destination email and provider collisions and preserves the synthetic baseline", () => {
  const db = storage.db;
  db.insert(user).values({ id: "existing", name: "Existing fixture", email: " FIRST-4@EXAMPLE.TEST ",
    createdAt: fixtureInstant, updatedAt: fixtureInstant }).run();
  db.insert(account).values({ id: "existing-link", accountId: "synthetic-first-subject", userId: "existing", providerId: "google",
    createdAt: fixtureInstant, updatedAt: fixtureInstant }).run();
  const before = state();
  const report = importIdentities(db, identityFixture(), "commit");
  expect(report.issues).toEqual([
    { reason: "email-collision", source: { kind: "members", id: 4 } },
    { reason: "google-subject-collision", source: { kind: "members", id: 10 } },
  ]);
  expect(report.destination).toEqual(emptyDestination);
  expect(state()).toEqual(before);
});

it.each(["active", "staged"] as const)("refuses a normalized username already held by an account with %s status", (status) => {
  const db = storage.db;
  db.insert(user).values({ id: "existing", name: "Existing fixture", username: "first-4", status,
    email: status === "active" ? "existing@example.test" : placeholderEmail("existing"), emailVerified: status === "active",
    createdAt: fixtureInstant, updatedAt: fixtureInstant }).run();
  const before = state();
  const writes = totalWrites();
  const report = importIdentities(db, fixtureWithMember(4, { username: " ＦＩＲＳＴ－４ " }), "commit");
  expect(report).toMatchObject({ outcome: "refused", issues: [{ reason: "username-collision", source: { kind: "members", id: 4 } }],
    destination: emptyDestination });
  expect(JSON.stringify(report)).not.toContain("first-4");
  expect(JSON.stringify(report)).not.toContain("ＦＩＲＳＴ－４");
  expect(totalWrites()).toBe(writes);
  expect(state()).toEqual(before);
});

it("refuses an occupied slug even when the existing community has no import mappings", () => {
  const source = identityFixture();
  storage.db.insert(community).values({ id: "existing-community", slug: source.slug, name: "Existing fixture",
    purpose: "Existing purpose", guidelines: "Existing guidelines", theme: "grove", createdAt: fixtureInstant }).run();
  const before = state();
  expect(importIdentities(storage.db, source, "commit")).toMatchObject({
    outcome: "refused", issues: [{ reason: "target-slug-exists" }], destination: emptyDestination,
  });
  expect(state()).toEqual(before);
});

it("keeps source IDs and display names community-scoped and reserves login keys across imports", () => {
  const db = storage.db;
  const first = committedId(importIdentities(db, identityFixture(), "commit"));
  const second = committedId(importIdentities(db, identityFixture("second"), "commit"));
  const byCommunity = (communityId: string) => db.select({ membershipId: virtueCrewIdentity.membershipId,
    accountId: membership.accountId, displayName: membership.displayName }).from(virtueCrewIdentity)
    .innerJoin(membership, eq(membership.id, virtueCrewIdentity.membershipId))
    .where(and(eq(virtueCrewIdentity.communityId, communityId), eq(virtueCrewIdentity.sourceKind, "member"), eq(virtueCrewIdentity.sourceId, 1))).get();
  const firstIdentity = byCommunity(first);
  const secondIdentity = byCommunity(second);
  if (!firstIdentity || !secondIdentity) throw new Error("Expected both scoped identity mappings");
  expect(firstIdentity.displayName).toBe(secondIdentity.displayName);
  expect(firstIdentity.accountId).not.toBe(secondIdentity.accountId);
  expect(firstIdentity.membershipId).not.toBe(secondIdentity.membershipId);
  expect(() => db.update(virtueCrewIdentity).set({ communityId: second, sourceId: 100 })
    .where(eq(virtueCrewIdentity.membershipId, firstIdentity.membershipId)).run()).toThrow(/FOREIGN KEY/);

  const source = { ...identityFixture(), slug: "synthetic-third-target" };
  const before = state();
  const report = importIdentities(db, source, "commit");
  expect(report.issues.map(({ reason }) => reason)).toEqual([
    "username-collision", "username-collision", "email-collision", "username-collision", "username-collision", "google-subject-collision",
  ]);
  expect(state()).toEqual(before);
});

it("exercises the complete write path in a dry run and leaves a retryable destination", () => {
  const source = identityFixture();
  const before = state();
  const writes = totalWrites();
  const dryRun = importIdentities(storage.db, source, "dry-run");
  expect(dryRun).toMatchObject({ outcome: "dry-run", checkedDestination: importedDestination, destination: emptyDestination, issues: [] });
  expect(totalWrites() - writes).toBe(13);
  expect(state()).toEqual(before);
  expect(importIdentities(storage.db, source, "commit").counts).toEqual(dryRun.counts);
});

it.each(["commit", "dry-run"] as const)("rolls back all rows when the last mapping fails in %s mode", (mode) => {
  storage.db.$client.exec(`CREATE TEMP TRIGGER fail_last_mapping BEFORE INSERT ON virtue_crew_import_identity
    WHEN NEW.source_id = 10 BEGIN SELECT RAISE(ABORT, 'synthetic private value'); END`);
  const before = state();
  const writes = totalWrites();
  const report = importIdentities(storage.db, identityFixture(), mode);
  expect(report).toMatchObject({ outcome: "refused", issues: [{ reason: "destination-write-failed" }], destination: emptyDestination });
  expect(JSON.stringify(report)).not.toContain("synthetic private value");
  expect(report.counts.members).toEqual({ source: 4, mapped: 0, omitted: 0, unresolved: 4 });
  expect(totalWrites() - writes).toBe(12);
  expect(state()).toEqual(before);
  storage.db.$client.exec("DROP TRIGGER fail_last_mapping");
  expect(importIdentities(storage.db, identityFixture(), "commit").destination).toEqual(importedDestination);
});

it("refuses to commit when database rows fail reconciliation", () => {
  storage.db.$client.exec(`CREATE TEMP TRIGGER skip_last_mapping BEFORE INSERT ON virtue_crew_import_identity
    WHEN NEW.source_id = 10 BEGIN SELECT RAISE(IGNORE); END`);
  const before = state();
  expect(importIdentities(storage.db, identityFixture(), "commit")).toMatchObject({
    outcome: "refused", issues: [{ reason: "destination-mismatch" }], destination: emptyDestination,
    checkedDestination: { ...importedDestination, mappings: 3 },
  });
  expect(state()).toEqual(before);
});

it("repeats from fresh storage and refuses to replay after reopening the populated file", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-synthetic-import-"));
  const filename = join(directory, "test.sqlite");
  const source = identityFixture();
  try {
    const fresh = importIdentities(storage.db, source, "commit");
    const file = openDatabase(filename);
    try {
      const first = importIdentities(file.db, source, "commit");
      expect(first.counts).toEqual(fresh.counts);
      expect(first.destination).toEqual(fresh.destination);
      expect(committedId(first)).not.toBe(committedId(fresh));
    } finally { file.close(); }

    const reopened = openDatabase(filename);
    try {
      const replay = importIdentities(reopened.db, source, "commit");
      expect(replay).toMatchObject({ outcome: "refused", destination: emptyDestination });
      expect(replay.issues).toContainEqual({ reason: "target-slug-exists" });
      expect(reopened.db.select().from(community).all()).toHaveLength(1);
      expect(reopened.db.select().from(virtueCrewIdentity).all()).toHaveLength(4);
    } finally { reopened.close(); }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

function runCommand(args: string[]) {
  const command = spawnSync(process.execPath, ["--import", "tsx", "apps/api/src/migration/run.ts", ...args], {
    encoding: "utf8", timeout: 15_000,
    env: { ...process.env, FORCE_COLOR: undefined, NO_COLOR: undefined, TSX_TSCONFIG_PATH: "apps/api/tsconfig.json" },
  });
  if (command.error) throw command.error;
  return command;
}

it("defaults to a dry run through the offline entry point", () => {
  const dryRun = runCommand([]);
  expect(dryRun.status).toBe(0);
  expect(dryRun.stderr).toBe("");
  expect(JSON.parse(dryRun.stdout)).toMatchObject({ outcome: "dry-run", destination: emptyDestination });
}, 20_000);

it("reports crew-demo refusal through the offline entry point", () => {
  const refused = runCommand(["--fixture", "crew-demo", "--mode", "commit"]);
  expect(refused.status).toBe(1);
  expect(refused.stderr).toBe("");
  expect(JSON.parse(refused.stdout)).toMatchObject({ outcome: "refused", issues: [{ reason: "missing-operator" }] });
}, 20_000);

it.each([["--source", "synthetic-private.json"], ["--fixture", "synthetic-private.json"], ["synthetic-private.json"]].map((args) => ({ args })))(
  "refuses arbitrary source arguments without echoing them ($args)", ({ args }) => {
    const command = runCommand(args);
    expect(command.status).toBe(2);
    expect(command.stdout).toBe("");
    expect(JSON.parse(command.stderr)).toEqual({ outcome: "refused", issues: [{ reason: "invalid-options" }] });
  },
  20_000,
);
