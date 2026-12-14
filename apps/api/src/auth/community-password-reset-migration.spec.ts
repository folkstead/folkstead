import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { eq } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";
import { z } from "zod";
import { communityActivity, membership, passkey, user } from "#platform/api/schema";
import { meetupWelcomeOffer, meetupWelcomeRequest } from "#meetups/api";
import { openDatabase } from "../db/database.js";
import { account, communityPasswordReset, session } from "../db/schema/auth.js";
import { pushDevice } from "../db/schema/notifications.js";
import { issueCommunityPasswordReset } from "./community-password-reset.js";

it("upgrades existing accounts, credentials and sessions and lets the owner recover an existing email-free member", () => {
  const folder = "apps/api/migrations";
  const journal = z.object({ entries: z.array(z.object({ tag: z.string() })) });
  const { entries } = journal.parse(JSON.parse(readFileSync(join(folder, "meta/_journal.json"), "utf8")));
  const index = entries.findIndex(({ tag }) => tag.endsWith("_community_password_reset"));
  expect(index).toBeGreaterThan(0);
  const directory = mkdtempSync(join(tmpdir(), "folkstead-recovery-upgrade-"));
  const path = join(directory, "legacy.sqlite");

  try {
    const sqlite = new Sqlite(path);
    try {
      sqlite.pragma("foreign_keys = ON");
      sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
      const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
      for (const migration of readMigrationFiles({ migrationsFolder: folder }).slice(0, index)) {
        for (const statement of migration.sql) sqlite.exec(statement);
        record.run(migration.hash, migration.folderMillis);
      }
      sqlite.exec(`
        INSERT INTO community (id, slug, name, purpose, guidelines, theme, email_policy, created_at)
          VALUES ('garden', 'garden', 'Garden', 'Grow together', 'Be kind', 'grove', 'no-email-required', 0);
        INSERT INTO user (id, name, email, email_verified, email_free, username, created_at, updated_at) VALUES
          ('owner', 'Owner', 'owner@example.test', 1, 0, NULL, 0, 0),
          ('willow', 'Willow', 'willow@folkstead.placeholder.invalid', 0, 1, 'willow', 0, 0);
        INSERT INTO membership (id, community_id, account_id, display_name, role, created_at) VALUES
          ('garden-owner', 'garden', 'owner', 'Owner', 'owner', 0),
          ('garden-willow', 'garden', 'willow', 'Willow', 'member', 0);
        INSERT INTO account (id, user_id, account_id, provider_id, password, created_at, updated_at)
          VALUES ('willow-password', 'willow', 'willow', 'credential', 'synthetic-old-hash', 0, 0);
        INSERT INTO passkey (id, public_key, user_id, credential_id, counter, device_type, backed_up)
          VALUES ('owner-key', 'synthetic-key', 'owner', 'old-credential', 0, 'singleDevice', 0);
        INSERT INTO meetup (id, community_id, organizer_id, create_operation_key, create_fingerprint, title, description,
          start_at, planning_zone, duration_minutes, mode, location, meeting_url, created_at, updated_at)
          VALUES ('garden-meetup', 'garden', 'garden-owner', 'create-meetup', 'synthetic', 'Garden Meetup', '', 0, 'UTC', 60, 'in-person', '', '', 0, 0);
        INSERT INTO meetup_welcome_offer (id, community_id, meetup_id, member_id, proposal_revision)
          VALUES ('garden-welcome', 'garden', 'garden-meetup', 'garden-willow', 1);
        INSERT INTO meetup_welcome_request (id, community_id, meetup_id, requester_id, volunteer_id, proposal_revision, status, created_at)
          VALUES ('garden-greeting', 'garden', 'garden-meetup', 'garden-owner', 'garden-willow', 1, 'accepted', 0);
      `);
      sqlite.prepare("INSERT INTO session (id, user_id, token, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 0)")
        .run("owner-session", "owner", "synthetic-session", Date.now() + 60_000);
      sqlite.exec(`INSERT INTO push_device (id, account_id, session_id, endpoint, p256dh, auth, time_zone, quiet_from, quiet_until, direct_messages, quick_invites)
        VALUES ('owner-device', 'owner', 'owner-session', 'https://push.example.test/owner', 'synthetic', 'synthetic', 'UTC', '22:00', '08:00', 1, 1)`);
    } finally {
      sqlite.close();
    }

    const upgraded = openDatabase(path);
    try {
      const { db } = upgraded;
      expect(db.select().from(user).where(eq(user.id, "willow")).get()).toMatchObject({ username: "willow", passwordResetNotice: null });
      expect(db.select().from(account).get()?.password).toBe("synthetic-old-hash");
      expect(db.select().from(passkey).get()?.credentialID).toBe("old-credential");
      expect(db.select().from(session).get()?.token).toBe("synthetic-session");
      expect(db.select().from(pushDevice).get()).toMatchObject({ quietFrom: "22:00", quietUntil: "08:00", directMessages: true, quickInvites: true });
      const issued = issueCommunityPasswordReset(db, "http://localhost:5173", { id: "owner", sessionId: "owner-session" }, "garden", "garden-willow");
      expect(new URL(issued.url).hash).toMatch(/^#communityReset=/);
      expect(db.select().from(communityPasswordReset).get()).toMatchObject({ subjectId: "garden-willow", actorId: "garden-owner" });
      expect(db.select().from(meetupWelcomeOffer).get()?.id).toBe("garden-welcome");
      expect(db.select().from(meetupWelcomeRequest).get()?.status).toBe("accepted");
      db.update(membership).set({ displayName: "Willow Grove" }).where(eq(membership.id, "garden-willow")).run();
      expect(db.select().from(communityActivity).where(eq(communityActivity.kind, "name-changed")).get())
        .toMatchObject({ subjectId: "garden-willow", previousName: "Willow", subjectName: "Willow Grove" });
      db.update(membership).set({ status: "suspended" }).where(eq(membership.id, "garden-willow")).run();
      expect(db.select().from(meetupWelcomeOffer).get()).toBeUndefined();
      expect(db.select().from(meetupWelcomeRequest).get()?.status).toBe("ended");
      expect(db.$client.pragma("foreign_key_check")).toEqual([]);
    } finally {
      upgraded.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
