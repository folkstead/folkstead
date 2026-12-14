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

it("keeps Available to call on for communities that existed before it was a switch, and leaves new ones off", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-available-to-call-switch-migration-"));
  const path = join(directory, "before-switch.sqlite");
  const before = new Map([["empty", "{}"], ["directory-off", '{"members-directory":"off"}'], ["spaced", ' { "members-directory" : "on" } '], ["empty-spaced", " {  } "]]);
  const ids = new Map([...before.keys()].map((name) => [name, randomUUID()]));
  try {
    const sqlite = new Sqlite(path);
    try {
      sqlite.pragma("foreign_keys = ON");
      sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
      const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
      const { entries } = journalSchema.parse(JSON.parse(readFileSync("apps/api/migrations/meta/_journal.json", "utf8")));
      const switchMigration = entries.findIndex(({ tag }) => tag === "0042_available_to_call_switch");
      expect(switchMigration).toBeGreaterThan(0);
      for (const migration of readMigrationFiles({ migrationsFolder: "apps/api/migrations" }).slice(0, switchMigration)) {
        for (const statement of migration.sql) sqlite.exec(statement);
        record.run(migration.hash, migration.folderMillis);
      }
      const insert = sqlite.prepare(`INSERT INTO community (id, slug, name, purpose, guidelines, theme, feature_switches, created_at)
        VALUES (?, ?, ?, 'Spend time together', 'Be kind', 'grove', ?, 0)`);
      for (const [name, switches] of before) insert.run(ids.get(name), name, name, switches);
    } finally {
      sqlite.close();
    }
    const upgraded = openDatabase(path);
    try {
      const readId = (id: string) => {
        const row = upgraded.db.select().from(community).where(eq(community.id, id)).get();
        if (!row) throw new Error("Missing community");
        return row;
      };
      const read = (name: string) => readId(ids.get(name) ?? "");
      for (const name of before.keys()) expect(communityFeatures(read(name)), name).toContain("available-to-call");
      expect(storedFeatureSwitches(read("empty"))).toEqual({ "available-to-call": "on" });
      expect(storedFeatureSwitches(read("empty-spaced"))).toEqual({ "available-to-call": "on" });
      expect(storedFeatureSwitches(read("directory-off"))).toEqual({ "available-to-call": "on", "members-directory": "off" });
      expect(communityFeatures(read("directory-off"))).toEqual(["available-to-call", "discussions", "discussion-photos", "meetups", "find-a-time", "meetup-feedback", "meetup-photos", "attendee-names", "chat", "announcements", "direct-messages", "direct-message-photos", "chat-photos", "join-notices", "attendance-notices"]);
      expect(storedFeatureSwitches(read("spaced"))).toEqual({ "available-to-call": "on", "members-directory": "on" });

      const created = randomUUID();
      upgraded.db.insert(community).values({ id: created, slug: "newer", name: "Newer", purpose: "Make plans", guidelines: "Be kind", theme: "grove", createdAt: new Date() }).run();
      expect(communityFeatures(readId(created))).toEqual(["members-directory", "discussions", "discussion-photos", "meetups", "find-a-time", "meetup-feedback", "meetup-photos", "attendee-names", "chat", "announcements", "direct-messages", "direct-message-photos", "chat-photos", "join-notices", "attendance-notices"]);
    } finally {
      upgraded.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
