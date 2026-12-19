import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { and, eq } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { afterAll, beforeAll, expect, it } from "vitest";
import { z } from "zod";
import { communityHomeSchema } from "#communities/contracts";
import { meetupDetailSchema, meetupPrioritiesSchema, meetupWriteResultSchema } from "../../../../libs/contracts/src/meetup.js";
import { memberBlockStatusSchema } from "#members/contracts";
import { profileDateGrant, profileDateEntry } from "#profile-dates/api";
import { profileDateSettingsSchema, selfProfileDatesSchema, sharedMemberProfileSchema } from "#profile-dates/contracts";
import { comparableDisplayName } from "#platform/api";
import { openDatabase } from "../db/database.js";
import { openDirectFixture } from "../testing/direct-messages.js";
import type { DirectFixture, DirectName } from "../testing/direct-messages.js";

let f: DirectFixture;
beforeAll(async () => { f = await openDirectFixture("member-blocking", { staff: false }); }, 30_000);
afterAll(async () => f?.close());

function req(who: DirectName, path: string, options: { method?: string; json?: object; idempotent?: boolean } = {}) {
  return f.app.request(path, {
    cookie: f.cookies[who],
    ...(options.method ? { method: options.method } : {}),
    ...(options.idempotent ? { headers: { "idempotency-key": randomUUID() } } : {}),
    ...(options.json ? { json: options.json } : {}),
  });
}

async function setupProfileFields(communityId: string, owner: DirectName) {
  const settingsPath = `/api/communities/${communityId}/profile-dates/settings`;
  const current = profileDateSettingsSchema.parse(await (await req(owner, settingsPath)).json());
  const sectionId = randomUUID();
  const phoneId = randomUUID();
  const emailId = randomUUID();
  const dateId = randomUUID();
  const bioId = randomUUID();
  const saved = await req(owner, settingsPath, {
    method: "PUT",
    json: {
      expectedRevision: current.revision,
      fields: [
        ...current.fields,
        { id: phoneId, type: "phone", name: "Phone", helpText: "", archived: false, required: false, sharing: "selected-or-community" },
        { id: emailId, type: "email", name: "Email", helpText: "", archived: false, required: false, sharing: "selected-or-community" },
        { id: dateId, type: "date", name: "Anniversary", helpText: "", archived: false, required: false, format: "month-day", sharing: "selected-or-community" },
        { id: bioId, type: "text", name: "Short note", helpText: "", archived: false, required: false, format: "short", sharing: "community-visible" },
      ],
      layout: {
        sections: [
          ...current.layout.sections,
          { id: sectionId, name: "Contact", icon: null, fieldIds: [phoneId, emailId, dateId, bioId], subsections: [] },
        ],
      },
    },
  });
  expect(saved.status).toBe(200);
  const revision = profileDateSettingsSchema.parse(await saved.json()).revision;
  return { revision, phoneId, emailId, dateId, bioId };
}

async function saveEntry(
  who: DirectName, communityId: string, fieldId: string,
  body: { expectedRevision: number; expectedVersion: number; value: string; shared: boolean; recipientIds?: string[] },
) {
  return req(who, `/api/communities/${communityId}/profile-dates/me/${fieldId}`, { method: "PUT", json: body });
}

async function readProfile(viewer: DirectName, communityId: string, targetId: string) {
  const response = await req(viewer, `/api/communities/${communityId}/members/${targetId}/profile`);
  expect(response.status).toBe(200);
  return sharedMemberProfileSchema.parse(await response.json());
}

async function selfFieldVersion(who: DirectName, communityId: string, fieldId: string) {
  const self = selfProfileDatesSchema.parse(await (await req(who, `/api/communities/${communityId}/profile-dates/me`)).json());
  const field = self.fields.find(({ id }) => id === fieldId);
  return field?.version ?? 0;
}

it("blocks and unblocks from profiles even with Direct Messages off, permanently revoking Selected Members grants and hiding contacts both ways within one community", async () => {
  const first = await setupProfileFields(f.communityId, "owner");
  const second = await setupProfileFields(f.otherCommunityId, "other");
  const aliceA = f.member("alice", f.communityId).id;
  const bobA = f.member("bob", f.communityId).id;
  const carolA = f.member("carol", f.communityId).id;
  const aliceB = f.member("alice", f.otherCommunityId).id;
  const bobB = f.member("bob", f.otherCommunityId).id;

  // Alice shares community-wide phone, Selected Members email (to Bob and Carol), community-wide date, and bio in community A.
  expect((await saveEntry("alice", f.communityId, first.phoneId, { expectedRevision: first.revision, expectedVersion: 0, value: "+14155550111", shared: true })).status).toBe(204);
  expect((await saveEntry("alice", f.communityId, first.emailId, { expectedRevision: first.revision, expectedVersion: 0, value: "alice@example.test", shared: false, recipientIds: [bobA, carolA] })).status).toBe(204);
  expect((await saveEntry("alice", f.communityId, first.dateId, { expectedRevision: first.revision, expectedVersion: 0, value: "05-14", shared: true })).status).toBe(204);
  expect((await saveEntry("alice", f.communityId, first.bioId, { expectedRevision: first.revision, expectedVersion: 0, value: "Hello from A", shared: true })).status).toBe(204);

  // Bob shares community-wide phone and Selected Members date (to Alice) in community A.
  expect((await saveEntry("bob", f.communityId, first.phoneId, { expectedRevision: first.revision, expectedVersion: 0, value: "+14155550222", shared: true })).status).toBe(204);
  expect((await saveEntry("bob", f.communityId, first.dateId, { expectedRevision: first.revision, expectedVersion: 0, value: "09-21", shared: false, recipientIds: [aliceA] })).status).toBe(204);

  // In community B, Alice shares community-wide phone and Selected Members email (to Bob).
  expect((await saveEntry("alice", f.otherCommunityId, second.phoneId, { expectedRevision: second.revision, expectedVersion: 0, value: "+14155550333", shared: true })).status).toBe(204);
  expect((await saveEntry("alice", f.otherCommunityId, second.emailId, { expectedRevision: second.revision, expectedVersion: 0, value: "alice-b@example.test", shared: false, recipientIds: [bobB] })).status).toBe(204);

  // Turn Direct Messages OFF in community A; profile blocking must still work!
  expect((await req("owner", `/api/communities/${f.communityId}/features/direct-messages`, { method: "PATCH", json: { mode: "off", expectedMode: "on" } })).status).toBe(200);
  expect((await req("alice", f.base(f.communityId))).status).toBe(404);

  // Self-block and foreign-member block are rejected.
  expect((await req("alice", `/api/communities/${f.communityId}/members/${aliceA}/block`, { method: "PUT" })).status).toBe(400);
  expect((await req("alice", `/api/communities/${f.communityId}/members/${bobB}/block`, { method: "PUT" })).status).toBe(404);

  const aliceEmailBefore = await selfFieldVersion("alice", f.communityId, first.emailId);
  const bobDateBefore = await selfFieldVersion("bob", f.communityId, first.dateId);

  // Alice blocks Bob from Bob's profile while Direct Messages is off.
  const blocked = await req("alice", `/api/communities/${f.communityId}/members/${bobA}/block`, { method: "PUT" });
  expect(blocked.status).toBe(200);
  expect(memberBlockStatusSchema.parse(await blocked.json())).toEqual({ blockedByMe: true });

  // Entry versions bumped for both sides' revoked Selected Members grants.
  expect(await selfFieldVersion("alice", f.communityId, first.emailId)).toBeGreaterThan(aliceEmailBefore);
  expect(await selfFieldVersion("bob", f.communityId, first.dateId)).toBeGreaterThan(bobDateBefore);

  // While blocked: phone and email are hidden BOTH ways, Selected Members grants are gone, while bio and community-shared dates stay visible.
  const bobSeesAlice = await readProfile("bob", f.communityId, aliceA);
  expect(Boolean(bobSeesAlice.blockedByMe)).toBe(false);
  expect(bobSeesAlice.fields.map(({ id }) => id).sort()).toEqual([first.bioId, first.dateId].sort());

  const aliceSeesBob = await readProfile("alice", f.communityId, bobA);
  expect(aliceSeesBob.blockedByMe).toBe(true);
  expect(aliceSeesBob.fields).toEqual([]);

  // Carol (not blocked) still sees Alice's community-wide phone and her Selected Members email grant.
  const carolSeesAlice = await readProfile("carol", f.communityId, aliceA);
  expect(carolSeesAlice.fields.map(({ id }) => id)).toEqual(expect.arrayContaining([first.phoneId, first.emailId, first.dateId, first.bioId]));

  // Trying to select a blocked member as a recipient fails with the generic unavailable error.
  const currentAliceEmailVersion = await selfFieldVersion("alice", f.communityId, first.emailId);
  const regrant = await saveEntry("alice", f.communityId, first.emailId, {
    expectedRevision: first.revision, expectedVersion: currentAliceEmailVersion, value: "alice@example.test", shared: false, recipientIds: [bobA],
  });
  expect(regrant.status).toBe(409);
  expect(await f.code(regrant)).toBe("PROFILE_DATE_RECIPIENTS_UNAVAILABLE");

  // Community B is completely untouched by the block in Community A.
  const bobSeesAliceInB = await readProfile("bob", f.otherCommunityId, aliceB);
  expect(Boolean(bobSeesAliceInB.blockedByMe)).toBe(false);
  expect(bobSeesAliceInB.fields.map(({ id }) => id).sort()).toEqual([second.emailId, second.phoneId].sort());

  // Unblock from profile (still with Direct Messages off): community-wide phones return, revoked Selected Members grants stay revoked.
  const unblocked = await req("alice", `/api/communities/${f.communityId}/members/${bobA}/block`, { method: "DELETE" });
  expect(unblocked.status).toBe(200);
  expect(memberBlockStatusSchema.parse(await unblocked.json())).toEqual({ blockedByMe: false });

  const bobAfterUnblock = await readProfile("bob", f.communityId, aliceA);
  expect(bobAfterUnblock.fields.map(({ id }) => id).sort()).toEqual([first.bioId, first.dateId, first.phoneId].sort());
  const aliceAfterUnblock = await readProfile("alice", f.communityId, bobA);
  expect(Boolean(aliceAfterUnblock.blockedByMe)).toBe(false);
  expect(aliceAfterUnblock.fields.map(({ id }) => id)).toEqual([first.phoneId]);

  // Turn Direct Messages back on for subsequent tests.
  expect((await req("owner", `/api/communities/${f.communityId}/features/direct-messages`, { method: "PATCH", json: { mode: "on", expectedMode: "off" } })).status).toBe(200);
}, 20_000);

it("hides blocked organizers' Meetups from Home priorities and ends Welcome Buddies on profile block", async () => {
  const meetups = `/api/communities/${f.communityId}/meetups`;
  const created = await req("alice", meetups, {
    method: "POST", idempotent: true,
    json: {
      title: "Alice coffee", description: "", localStart: "2040-08-12T10:00", planningZone: "UTC", utcOffsetMinutes: 0,
      durationMinutes: 60, mode: "in-person", location: "Cafe",
    },
  });
  expect(created.status).toBe(201);
  const { id } = meetupWriteResultSchema.parse(await created.json());
  const path = `${meetups}/${id}`;

  const homeOf = async (who: DirectName) => {
    const res = await req(who, `/api/communities/${f.communityId}/home`);
    expect(res.status).toBe(200);
    const area = communityHomeSchema.parse(await res.json()).areas.find((entry) => entry.id === "meetups");
    return area ? meetupPrioritiesSchema.parse(area.data) : undefined;
  };

  // Before block, Bob sees Alice's Meetup in Home needsReply.
  const beforeHome = await homeOf("bob");
  expect(beforeHome?.needsReply.some((item) => item.id === id)).toBe(true);

  // Confirm Alice's Meetup, and also arrange a Welcome Buddy greeting between Alice and Bob on a confirmed Meetup organized by Owner.
  expect((await req("bob", path + "/rsvp", {
    method: "PUT", idempotent: true,
    json: { proposalRevision: 1, expectedRsvpVersion: 0, answer: "yes", participationMode: null, declineReason: null },
  })).status).toBe(200);
  expect((await req("alice", path + "/confirm", { method: "POST", idempotent: true, json: { expectedVersion: 1 } })).status).toBe(200);

  const welcomeMeetup = await req("owner", meetups, {
    method: "POST", idempotent: true,
    json: {
      title: "Welcome walk", description: "", localStart: "2040-09-12T10:00", planningZone: "UTC", utcOffsetMinutes: 0,
      durationMinutes: 60, mode: "in-person", location: "Park",
    },
  });
  expect(welcomeMeetup.status).toBe(201);
  const welcomePath = `${meetups}/${meetupWriteResultSchema.parse(await welcomeMeetup.json()).id}`;
  for (const who of ["alice", "bob"] as const) {
    expect((await req(who, welcomePath + "/rsvp", {
      method: "PUT", idempotent: true,
      json: { proposalRevision: 1, expectedRsvpVersion: 0, answer: "yes", participationMode: null, declineReason: null },
    })).status).toBe(200);
  }
  expect((await req("owner", welcomePath + "/confirm", { method: "POST", idempotent: true, json: { expectedVersion: 1 } })).status).toBe(200);
  expect((await req("alice", welcomePath + "/welcome", { method: "PUT", idempotent: true, json: { proposalRevision: 1, action: "volunteer", shareName: true } })).status).toBe(200);
  const offer = meetupDetailSchema.parse(await (await req("bob", welcomePath)).json()).welcome?.volunteers[0];
  if (!offer) throw new Error("Expected Alice's welcome offer");
  expect((await req("bob", welcomePath + "/welcome", { method: "PUT", idempotent: true, json: { proposalRevision: 1, action: "request", offerId: offer.id, shareName: true } })).status).toBe(200);
  const greeting = meetupDetailSchema.parse(await (await req("bob", welcomePath)).json()).welcome?.greeting;
  if (!greeting) throw new Error("Expected Bob's welcome greeting");
  expect((await req("alice", welcomePath + "/welcome", { method: "PUT", idempotent: true, json: { proposalRevision: 1, action: "accept", requestId: greeting.id } })).status).toBe(200);

  // Bob blocks Alice via profile block.
  const aliceA = f.member("alice", f.communityId).id;
  expect((await req("bob", `/api/communities/${f.communityId}/members/${aliceA}/block`, { method: "PUT" })).status).toBe(200);

  // Home priorities no longer surface Alice's confirmed Meetup to Bob, while Carol still sees it.
  const bobBlockedHome = await homeOf("bob");
  expect(bobBlockedHome?.nextConfirmed?.id === id).toBe(false);
  const carolHome = await homeOf("carol");
  expect(carolHome?.nextConfirmed?.id === id).toBe(true);

  // Unblocking leaves the Welcome Buddy greeting permanently ended, and restores Home priorities.
  expect((await req("bob", `/api/communities/${f.communityId}/members/${aliceA}/block`, { method: "DELETE" })).status).toBe(200);
  expect(meetupDetailSchema.parse(await (await req("bob", welcomePath)).json()).welcome).toMatchObject({ greeting: null, ended: true });
  const bobUnblockedHome = await homeOf("bob");
  expect(bobUnblockedHome?.nextConfirmed?.id === id).toBe(true);
}, 20_000);

it("migration 0079 backfills two-way grant revocation and bumps entry versions for pre-existing blocks", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-block-backfill-"));
  const path = join(directory, "legacy.sqlite");
  try {
    const legacy = new Sqlite(path);
    try {
      legacy.pragma("foreign_keys = ON");
      legacy.function("activity_name", { deterministic: true }, (name: unknown) => typeof name === "string" ? comparableDisplayName(name) : null);
      legacy.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
      const record = legacy.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
      const { entries } = z.object({ entries: z.array(z.object({ tag: z.string() })) })
        .parse(JSON.parse(readFileSync("apps/api/migrations/meta/_journal.json", "utf8")));
      const cutoff = entries.findIndex(({ tag }) => tag.endsWith("_blocking_verification"));
      expect(cutoff).toBeGreaterThan(0);
      const migrations = readMigrationFiles({ migrationsFolder: "apps/api/migrations" });
      legacy.transaction(() => {
        for (const migration of migrations.slice(0, cutoff)) {
          for (const statement of migration.sql) legacy.exec(statement);
          record.run(migration.hash, migration.folderMillis);
        }
        legacy.exec(`
          INSERT INTO user (id, name, email, email_verified, status, created_at, updated_at) VALUES
            ('u1', 'Alice', 'a@example.test', 1, 'active', 0, 0),
            ('u2', 'Bob', 'b@example.test', 1, 'active', 0, 0),
            ('u3', 'Carol', 'c@example.test', 1, 'active', 0, 0);
          INSERT INTO community (id, slug, name, purpose, guidelines, theme, created_at) VALUES
            ('c1', 'one', 'One', 'P', 'G', 'grove', 0);
          INSERT INTO membership (id, community_id, account_id, display_name, role, status, created_at) VALUES
            ('m1', 'c1', 'u1', 'Alice', 'owner', 'active', 0),
            ('m2', 'c1', 'u2', 'Bob', 'member', 'active', 0),
            ('m3', 'c1', 'u3', 'Carol', 'member', 'active', 0);
          INSERT INTO profile_date_settings (community_id, revision) VALUES ('c1', 1);
          INSERT INTO profile_date_field (id, community_id, name, help_text, format, sharing, archived, position, type) VALUES
            ('f1', 'c1', 'Phone', '', 'none', 'selected-members', 0, 0, 'phone');
          INSERT INTO profile_date_entry (community_id, membership_id, field_id, value, shared, version) VALUES
            ('c1', 'm1', 'f1', '+14155550101', 0, 1),
            ('c1', 'm2', 'f1', '+14155550102', 0, 2);
          INSERT INTO profile_date_grant (community_id, membership_id, field_id, recipient_id) VALUES
            ('c1', 'm1', 'f1', 'm2'),
            ('c1', 'm1', 'f1', 'm3'),
            ('c1', 'm2', 'f1', 'm1');
          INSERT INTO direct_conversation (id, community_id, low_member_id, high_member_id, created_by_id, create_operation_key, create_fingerprint, created_at, last_activity_at) VALUES
            ('dc1', 'c1', 'm1', 'm2', 'm1', 'op1', 'fp1', 0, 0);
          INSERT INTO direct_block (community_id, conversation_id, blocker_id, created_at) VALUES
            ('c1', 'dc1', 'm1', 0);
        `);
      })();
    } finally {
      legacy.close();
    }

    const upgraded = openDatabase(path);
    try {
      const remaining = upgraded.db.select().from(profileDateGrant).where(eq(profileDateGrant.communityId, "c1")).all();
      expect(remaining).toEqual([{ communityId: "c1", membershipId: "m1", fieldId: "f1", recipientId: "m3" }]);
      const versions = upgraded.db.select({ member: profileDateEntry.membershipId, version: profileDateEntry.version })
        .from(profileDateEntry).where(and(eq(profileDateEntry.communityId, "c1"), eq(profileDateEntry.fieldId, "f1"))).all();
      expect(versions).toEqual(expect.arrayContaining([{ member: "m1", version: 2 }, { member: "m2", version: 3 }]));
      const hasOldTrigger = upgraded.db.$client.prepare("SELECT name FROM sqlite_schema WHERE type = 'trigger' AND name = 'meetup_welcome_blocked_pair'").get();
      expect(hasOldTrigger).toBeUndefined();
    } finally {
      upgraded.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
