import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { asc, eq } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";
import { z } from "zod";
import { openDatabase } from "../db/database.js";
import { invitation, invitationEnrollment } from "../db/schema.js";

it("preserves bound invitations and their staged and admitted enrollments on upgrade", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-invitation-upgrade-"));
  const path = join(directory, "legacy.sqlite");
  const migrationsFolder = "apps/api/migrations";
  const journalSchema = z.object({ entries: z.array(z.object({ tag: z.string() })) });
  const { entries } = journalSchema.parse(JSON.parse(readFileSync(join(migrationsFolder, "meta/_journal.json"), "utf8")));
  const upgradeIndex = entries.findIndex(({ tag }) => tag.endsWith("_unbound_invitations"));
  expect(upgradeIndex).toBeGreaterThan(0);

  try {
    const sqlite = new Sqlite(path);
    try {
      sqlite.pragma("foreign_keys = ON");
      sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
      const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
      for (const migration of readMigrationFiles({ migrationsFolder }).slice(0, upgradeIndex)) {
        for (const statement of migration.sql) sqlite.exec(statement);
        record.run(migration.hash, migration.folderMillis);
      }
      sqlite.exec(`
        INSERT INTO community (id, slug, name, purpose, guidelines, theme, created_at)
          VALUES ('garden', 'garden', 'Garden', 'Grow together', 'Be kind', 'grove', 0);
        INSERT INTO user (id, name, email, status, created_at, updated_at)
          VALUES ('stage', 'Staged', 'staged@example.test', 'staged', 0, 0),
                 ('joined', 'Joined', 'joined@example.test', 'active', 0, 0);
        INSERT INTO invitation (id, community_id, email, token_hash, expires_at, accepted_at, created_at, delivery_status)
          VALUES ('pending', 'garden', 'pending@example.test', 'pending-hash', 2000, NULL, 0, 'sent'),
                 ('accepted', 'garden', 'joined@example.test', 'accepted-hash', 2000, 500, 0, 'not_requested');
        INSERT INTO invitation_enrollment (key_hash, invitation_id, account_id, expires_at, admitted_at)
          VALUES ('first', 'pending', 'stage', 1000, NULL),
                 ('second', 'accepted', 'joined', 1000, 500);
      `);
    } finally {
      sqlite.close();
    }

    const upgraded = openDatabase(path);
    try {
      const rows = upgraded.db.select().from(invitation).orderBy(asc(invitation.id)).all();
      expect(rows).toEqual([
        {
          id: "accepted", communityId: "garden", email: "joined@example.test", tokenHash: "accepted-hash",
          expiresAt: new Date(2000), acceptedAt: new Date(500), revokedAt: null, createdAt: new Date(0),
          deliveryStatus: "not_requested", recipientLabel: null, proposedDisplayName: null, operationId: null,
        },
        {
          id: "pending", communityId: "garden", email: "pending@example.test", tokenHash: "pending-hash",
          expiresAt: new Date(2000), acceptedAt: null, revokedAt: null, createdAt: new Date(0),
          deliveryStatus: "sent", recipientLabel: null, proposedDisplayName: null, operationId: null,
        },
      ]);
      const enrollments = () => upgraded.db.select().from(invitationEnrollment).orderBy(asc(invitationEnrollment.keyHash)).all();
      const admitted = { keyHash: "second", invitationId: "accepted", accountId: "joined", expiresAt: new Date(1000), admittedAt: new Date(500) };
      expect(enrollments()).toEqual([
        { keyHash: "first", invitationId: "pending", accountId: "stage", expiresAt: new Date(1000), admittedAt: null },
        admitted,
      ]);
      expect(upgraded.db.$client.pragma("foreign_key_check")).toEqual([]);
      upgraded.db.delete(invitation).where(eq(invitation.id, "pending")).run();
      expect(enrollments()).toEqual([admitted]);
    } finally {
      upgraded.close();
    }
  } finally {
    // The directory is owned by this fixture and lives under the system temp directory.
    rmSync(directory, { recursive: true, force: true });
  }
});
