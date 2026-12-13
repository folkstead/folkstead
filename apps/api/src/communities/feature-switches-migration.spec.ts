import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";
import { z } from "zod";
import { communityFeatures, storedFeatureSwitches } from "#platform/api";
import { community } from "#platform/api/schema";
import { openDatabase } from "../db/database.js";

const journalSchema = z.object({ entries: z.array(z.object({ tag: z.string() })) });

it("keeps the Members Directory on for a community created before feature switches", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-feature-switches-migration-"));
  const path = join(directory, "before-switches.sqlite");
  const id = randomUUID();
  try {
    const sqlite = new Sqlite(path);
    try {
      sqlite.pragma("foreign_keys = ON");
      sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
      const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
      const { entries } = journalSchema.parse(JSON.parse(readFileSync("apps/api/migrations/meta/_journal.json", "utf8")));
      const switches = entries.findIndex(({ tag }) => tag === "0040_feature_switches");
      expect(switches).toBeGreaterThan(0);
      for (const migration of readMigrationFiles({ migrationsFolder: "apps/api/migrations" }).slice(0, switches)) {
        for (const statement of migration.sql) sqlite.exec(statement);
        record.run(migration.hash, migration.folderMillis);
      }
      sqlite.prepare(`INSERT INTO community (id, slug, name, purpose, guidelines, theme, created_at)
        VALUES (?, 'older', 'Older', 'Spend time together', 'Be kind', 'grove', 0)`).run(id);
    } finally {
      sqlite.close();
    }
    const upgraded = openDatabase(path);
    try {
      const row = upgraded.db.select().from(community).get();
      // The column starts as {}; later migrations may write choices of their own, but none for the directory.
      expect(row ? storedFeatureSwitches(row) : {}).not.toHaveProperty("members-directory");
      expect(row ? communityFeatures(row) : []).toContain("members-directory");
    } finally {
      upgraded.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
