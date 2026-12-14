import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { eq } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";
import { z } from "zod";
import type { FeatureId, FeatureSwitches } from "#contracts/features";
import { communityFeatures, storedFeatureSwitches } from "#platform/api";
import { community } from "#platform/api/schema";
import { profileCelebrationSettings } from "../db/schema.js";
import { openDatabase } from "../db/database.js";

const journalSchema = z.object({ entries: z.array(z.object({ tag: z.string() })) });
const columnSchema = z.object({ name: z.string() });

// The five community columns, by the feature each became.
const columns = {
  "direct-messages": "direct_messages",
  "direct-message-photos": "direct_message_photos",
  "chat-photos": "chat_photos",
  "join-notices": "join_notices",
  "attendance-notices": "attendance_notices",
} as const;
type Setting = keyof typeof columns;
const settings = Object.keys(columns).filter((key): key is Setting => Object.hasOwn(columns, key));

interface Before {
  name: string;
  off: readonly Setting[];
  // The Celebrations row's switch, or null for no row.
  celebrations: "on" | "off" | null;
  switches: string;
  // The switches already stored, as they read.
  stored: FeatureSwitches;
}

const before: readonly Before[] = [
  ...settings.map((setting): Before => ({ name: `${setting}-off`, off: [setting], celebrations: null, switches: "{}", stored: {} })),
  { name: "all-off-other", off: settings, celebrations: "on", switches: '{"members-directory":"off"}', stored: { "members-directory": "off" } },
  { name: "all-off-spaced", off: settings, celebrations: "off", switches: ' { "members-directory" : "on" } ', stored: { "members-directory": "on" } },
  { name: "some-off-blank", off: ["direct-messages", "join-notices"], celebrations: "on", switches: " {  } ", stored: {} },
  { name: "on-empty", off: [], celebrations: null, switches: "{}", stored: {} },
  { name: "on-other", off: [], celebrations: "off", switches: '{"members-directory":"off"}', stored: { "members-directory": "off" } },
  { name: "celebrations-on", off: [], celebrations: "on", switches: "{}", stored: {} },
  { name: "celebrations-on-other", off: [], celebrations: "on", switches: '{"meetups":"off"}', stored: { meetups: "off" } },
];

const defaults: FeatureId[] = [
  "members-directory", "discussions", "discussion-photos", "meetups", "find-a-time", "meetup-feedback", "meetup-photos", "attendee-names",
  "chat", "announcements", "direct-messages", "direct-message-photos", "chat-photos", "join-notices", "attendance-notices",
];

function tableColumns(sqlite: Sqlite.Database, table: string): string[] {
  const rows = sqlite.pragma(`table_info(${table})`);
  return Array.isArray(rows) ? rows.map((row: unknown) => columnSchema.parse(row).name) : [];
}

it("keeps every community's choice for the Chat sub-features as switches, and drops the columns", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-chat-sub-feature-migration-"));
  const path = join(directory, "before-switches.sqlite");
  const ids = new Map<string, string>(before.map(({ name }) => [name, randomUUID()]));
  const fields = new Map<string, string>(before.filter(({ celebrations }) => celebrations !== null).map(({ name }) => [name, randomUUID()]));
  try {
    const sqlite = new Sqlite(path);
    try {
      sqlite.pragma("foreign_keys = ON");
      sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
      const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
      const { entries } = journalSchema.parse(JSON.parse(readFileSync("apps/api/migrations/meta/_journal.json", "utf8")));
      const switchIndex = entries.findIndex(({ tag }) => tag === "0046_chat_sub_feature_switches");
      expect(switchIndex).toBeGreaterThan(0);
      for (const migration of readMigrationFiles({ migrationsFolder: "apps/api/migrations" }).slice(0, switchIndex)) {
        for (const statement of migration.sql) sqlite.exec(statement);
        record.run(migration.hash, migration.folderMillis);
      }
      const insert = sqlite.prepare(`INSERT INTO community (id, slug, name, purpose, guidelines, theme, created_at, feature_switches,
        direct_messages, direct_message_photos, chat_photos, join_notices, attendance_notices)
        VALUES (?, ?, 'Older', 'Spend time together', 'Be kind', 'grove', 0, ?, ?, ?, ?, ?, ?)`);
      const dates = sqlite.prepare("INSERT INTO profile_date_settings (community_id, revision) VALUES (?, 1)");
      const field = sqlite.prepare(`INSERT INTO profile_date_field (id, community_id, name, help_text, type, format, archived, position)
        VALUES (?, ?, 'Sober Date', '', 'date', 'full-date', 0, 0)`);
      const celebrate = sqlite.prepare("INSERT INTO profile_celebration_settings (community_id, celebrations, field_id) VALUES (?, ?, ?)");
      for (const { name, off, celebrations, switches } of before) {
        const id = ids.get(name);
        insert.run(id, name, switches, ...settings.map((setting) => off.includes(setting) ? "off" : "on"));
        if (celebrations === null) continue;
        dates.run(id);
        field.run(fields.get(name), id);
        celebrate.run(id, celebrations, fields.get(name));
      }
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
      for (const { name, off, celebrations, switches, stored } of before) {
        const row = read(name);
        const expected: FeatureSwitches = { ...stored };
        for (const setting of off) expected[setting] = "off";
        if (celebrations === "on") expected.celebrations = "on";
        expect(storedFeatureSwitches(row), name).toEqual(expected);
        // Nothing is written where every choice is the default.
        if (off.length === 0 && celebrations !== "on") expect(row.featureSwitches, name).toBe(switches);
        const features = communityFeatures(row);
        for (const setting of off) expect(features, name).not.toContain(setting);
        expect(features.includes("celebrations"), name).toBe(celebrations === "on");
        // The chosen field stays where it was.
        if (celebrations !== null) {
          const chosen = upgraded.db.select().from(profileCelebrationSettings).where(eq(profileCelebrationSettings.communityId, row.id)).get();
          expect(chosen?.fieldId, name).toBe(fields.get(name));
        }
      }
      expect(communityFeatures(read("on-empty"))).toEqual(defaults);
      expect(communityFeatures(read("on-other"))).toEqual(defaults.filter((id) => id !== "members-directory"));
      expect(communityFeatures(read("celebrations-on"))).toEqual([...defaults, "celebrations"]);
      // Photos in Direct Messages is hidden with Direct Messages, and keeps its own choice.
      expect(storedFeatureSwitches(read("direct-messages-off"))).toEqual({ "direct-messages": "off" });
      expect(communityFeatures(read("direct-messages-off"))).not.toContain("direct-message-photos");
      expect(communityFeatures(read("direct-message-photos-off"))).toContain("direct-messages");
      // Attendance Notices off leaves Meetups alone; Meetups off leaves the notice's choice alone.
      expect(communityFeatures(read("attendance-notices-off"))).toContain("meetups");
      expect(storedFeatureSwitches(read("celebrations-on-other"))).toEqual({ meetups: "off", celebrations: "on" });
      expect(communityFeatures(read("celebrations-on-other"))).not.toContain("attendance-notices");
    } finally {
      upgraded.close();
    }
    const after = new Sqlite(path, { readonly: true });
    try {
      const left = tableColumns(after, "community");
      for (const column of Object.values(columns)) expect(left).not.toContain(column);
      expect(tableColumns(after, "profile_celebration_settings")).toEqual(["community_id", "field_id"]);
    } finally {
      after.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
