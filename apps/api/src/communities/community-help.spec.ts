import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";
import { z } from "zod";
import { community } from "#platform/api/schema";
import { communityHelp } from "#communities/api";
import { openDatabase } from "../db/database.js";
import { createCommunity, createPerson } from "../testing/community-world.js";
import { openTestApp } from "../testing/test-app.js";

const journalSchema = z.object({ entries: z.array(z.object({ tag: z.string() })) });

it("adds community Help storage to an existing database without changing its communities", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-help-migration-"));
  const path = join(directory, "older.sqlite");
  const migrationsFolder = "apps/api/migrations";
  const id = randomUUID();
  try {
    const sqlite = new Sqlite(path);
    try {
      sqlite.pragma("foreign_keys = ON");
      sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
      const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
      const { entries } = journalSchema.parse(JSON.parse(readFileSync(migrationsFolder + "/meta/_journal.json", "utf8")));
      const index = entries.findIndex(({ tag }) => tag.endsWith("_community_help"));
      expect(index).toBeGreaterThan(0);
      sqlite.transaction(() => {
        for (const migration of readMigrationFiles({ migrationsFolder }).slice(0, index)) {
          for (const statement of migration.sql) sqlite.exec(statement);
          record.run(migration.hash, migration.folderMillis);
        }
      })();
      sqlite.prepare(`INSERT INTO community (id, slug, name, purpose, guidelines, theme, created_at)
        VALUES (?, 'older', 'Older', 'Spend time together', 'Be kind', 'grove', 0)`).run(id);
    } finally {
      sqlite.close();
    }

    const upgraded = openDatabase(path);
    try {
      expect(upgraded.db.select().from(community).get()).toMatchObject({ id, slug: "older", name: "Older" });
      expect(upgraded.db.select().from(communityHelp).all()).toEqual([]);
      expect(() => upgraded.db.insert(communityHelp).values({ communityId: id, questions: "[]", revision: 0 }).run())
        .toThrow(/community_help_revision_positive/);
      expect(upgraded.db.insert(communityHelp).values({ communityId: id, questions: "[]", revision: 1 }).returning().get())
        .toEqual({ communityId: id, questions: "[]", revision: 1 });
    } finally {
      upgraded.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("accepts a full multilingual Help list through the app's JSON parser", async () => {
  const app = await openTestApp();
  try {
    const owner = await createPerson(app, "help-body-size@example.test");
    const id = await createCommunity(app, owner, "Community Library");
    const questions = Array.from({ length: 30 }, (_, index) => ({ id: randomUUID(), question: `質問 ${index + 1}`, answer: "本".repeat(2_000) }));
    const response = await app.request(`/api/communities/${id}/settings/help`, {
      method: "PUT", cookie: owner.cookie, json: { questions, revision: 0 },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ questions, revision: 1 });
  } finally {
    await app.close();
  }
});
