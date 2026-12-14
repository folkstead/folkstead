import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { eq } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";
import { z } from "zod";
import { communityFeatures, storedFeatureSwitches } from "#platform/api";
import { community } from "#platform/api/schema";
import { openDatabase } from "../db/database.js";

const journalSchema = z.object({ entries: z.array(z.object({ tag: z.string() })) });

// [name, photos, stored switches before the migration]
const before = [
  ["off-empty", "off", "{}"],
  ["off-other", "off", '{"members-directory":"off"}'],
  ["off-spaced", "off", ' { "members-directory" : "on" } '],
  ["off-blank", "off", " {  } "],
  ["on-empty", "on", "{}"],
  ["on-other", "on", '{"members-directory":"off"}'],
] as const;

it("keeps photos in Discussions off where the owner had turned them off, and drops the column", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-discussion-photos-migration-"));
  const path = join(directory, "before-switch.sqlite");
  const ids = new Map<string, string>(before.map(([name]) => [name, randomUUID()]));
  try {
    const sqlite = new Sqlite(path);
    try {
      sqlite.pragma("foreign_keys = ON");
      sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
      const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
      const { entries } = journalSchema.parse(JSON.parse(readFileSync("apps/api/migrations/meta/_journal.json", "utf8")));
      const switchIndex = entries.findIndex(({ tag }) => tag === "0043_discussion_photos_switch");
      expect(switchIndex).toBeGreaterThan(0);
      for (const migration of readMigrationFiles({ migrationsFolder: "apps/api/migrations" }).slice(0, switchIndex)) {
        for (const statement of migration.sql) sqlite.exec(statement);
        record.run(migration.hash, migration.folderMillis);
      }
      const insert = sqlite.prepare(`INSERT INTO community (id, slug, name, purpose, guidelines, theme, created_at, discussion_photos, feature_switches)
        VALUES (?, ?, 'Older', 'Spend time together', 'Be kind', 'grove', 0, ?, ?)`);
      for (const [name, photos, switches] of before) insert.run(ids.get(name), name, photos, switches);
    } finally {
      sqlite.close();
    }
    const upgraded = openDatabase(path);
    try {
      const read = (name: string) => {
        const row = upgraded.db.select().from(community).where(eq(community.id, ids.get(name) ?? "")).get();
        if (!row) throw new Error("Missing community " + name);
        return row;
      };
      const off = ["off-empty", "off-other", "off-spaced", "off-blank"].map(read);
      for (const row of off) {
        expect(storedFeatureSwitches(row)["discussion-photos"]).toBe("off");
        expect(communityFeatures(row)).toContain("discussions");
        expect(communityFeatures(row)).not.toContain("discussion-photos");
      }
      expect(storedFeatureSwitches(read("off-empty"))).toEqual({ "discussion-photos": "off" });
      expect(storedFeatureSwitches(read("off-other"))).toEqual({ "members-directory": "off", "discussion-photos": "off" });
      expect(storedFeatureSwitches(read("off-spaced"))).toEqual({ "members-directory": "on", "discussion-photos": "off" });
      expect(storedFeatureSwitches(read("off-blank"))).toEqual({ "discussion-photos": "off" });
      // Photos on is the default, so nothing is stored and the feature is effective.
      expect(read("on-empty").featureSwitches).toBe("{}");
      expect(read("on-other").featureSwitches).toBe('{"members-directory":"off"}');
      expect(communityFeatures(read("on-empty"))).toEqual(["members-directory", "discussions", "discussion-photos", "meetups", "find-a-time", "meetup-feedback", "meetup-photos", "attendee-names", "chat", "announcements", "direct-messages", "direct-message-photos", "chat-photos", "join-notices", "attendance-notices"]);
      expect(communityFeatures(read("on-other"))).toEqual(["discussions", "discussion-photos", "meetups", "find-a-time", "meetup-feedback", "meetup-photos", "attendee-names", "chat", "announcements", "direct-messages", "direct-message-photos", "chat-photos", "join-notices", "attendance-notices"]);
    } finally {
      upgraded.close();
    }
    const after = new Sqlite(path, { readonly: true });
    try {
      const columns = after.pragma("table_info(community)");
      expect(Array.isArray(columns) ? columns.map((column: unknown) => z.object({ name: z.string() }).parse(column).name) : []).not.toContain("discussion_photos");
    } finally {
      after.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
