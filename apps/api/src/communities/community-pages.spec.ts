import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";
import { z } from "zod";
import { community } from "#platform/api/schema";
import { communityHelp, communityPages } from "#communities/api";
import { communityPagesSettingsSchema } from "#contracts/community-pages";
import { openDatabase } from "../db/database.js";
import { createCommunity, createPerson } from "../testing/community-world.js";
import { openTestApp } from "../testing/test-app.js";

it("upgrades an existing community with Help questions without changing its content", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-pages-migration-"));
  const path = join(directory, "older.sqlite");
  const migrationsFolder = "apps/api/migrations";
  const id = randomUUID();
  const questions = JSON.stringify([{ id: randomUUID(), question: "When do we meet?", answer: "On Saturdays." }]);
  try {
    const sqlite = new Sqlite(path);
    try {
      sqlite.pragma("foreign_keys = ON");
      sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
      const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
      const journal = z.object({ entries: z.array(z.object({ tag: z.string() })) });
      const { entries } = journal.parse(JSON.parse(readFileSync(migrationsFolder + "/meta/_journal.json", "utf8")));
      const index = entries.findIndex(({ tag }) => tag.endsWith("_community_pages"));
      expect(index).toBeGreaterThan(0);
      sqlite.transaction(() => {
        for (const migration of readMigrationFiles({ migrationsFolder }).slice(0, index)) {
          for (const statement of migration.sql) sqlite.exec(statement);
          record.run(migration.hash, migration.folderMillis);
        }
      })();
      sqlite.prepare(`INSERT INTO community (id, slug, name, purpose, guidelines, theme, created_at)
        VALUES (?, 'older', 'Older', 'Spend time together', 'Be kind', 'grove', 0)`).run(id);
      sqlite.prepare("INSERT INTO community_help (community_id, questions, revision) VALUES (?, ?, 3)").run(id, questions);
    } finally {
      sqlite.close();
    }

    const upgraded = openDatabase(path);
    try {
      expect(upgraded.db.select().from(community).get()).toMatchObject({ id, name: "Older", purpose: "Spend time together", guidelines: "Be kind" });
      expect(upgraded.db.select().from(communityHelp).get()).toEqual({ communityId: id, questions, revision: 3 });
      expect(upgraded.db.select().from(communityPages).all()).toEqual([]);
      expect(() => upgraded.db.insert(communityPages).values({ communityId: id, pages: "[]", revision: 0 }).run())
        .toThrow(/community_pages_revision_positive/);
      upgraded.db.insert(communityPages).values({ communityId: id, pages: "[]", revision: 1 }).run();
      upgraded.db.delete(community).run();
      expect(upgraded.db.select().from(communityPages).all()).toEqual([]);
    } finally {
      upgraded.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("accepts ten pages of maximum-length multilingual text through the app JSON parser", async () => {
  const app = await openTestApp();
  try {
    const owner = await createPerson(app, "pages-body-size@example.test");
    const id = await createCommunity(app, owner, "Community Library");
    const pages = Array.from({ length: 10 }, (_, index) => ({ id: randomUUID(), title: `図書室 ${index + 1}`, body: "本".repeat(10_000) }));
    const response = await app.request(`/api/communities/${id}/settings/pages`, {
      method: "PUT", cookie: owner.cookie, json: { pages, revision: 0 },
    });
    expect(response.status).toBe(200);
    const saved = communityPagesSettingsSchema.parse(await response.json());
    expect(saved.revision).toBe(1);
    expect(saved.pages.map(({ id: pageId, title, body }) => ({ id: pageId, title, body }))).toEqual(pages);
  } finally {
    await app.close();
  }
});
