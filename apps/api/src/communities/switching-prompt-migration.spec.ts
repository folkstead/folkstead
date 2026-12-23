import Sqlite from "better-sqlite3";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";

it("retires the hint for accounts already active in two communities at upgrade", () => {
  const migrations = readMigrationFiles({ migrationsFolder: "apps/api/migrations" });
  const upgrade = migrations.findIndex(({ sql }) => sql.some((statement) => statement.includes("CREATE TABLE `switching_prompt`")));
  const migration = migrations[upgrade];
  if (!migration) throw new Error("Expected the switching prompt migration");

  const sqlite = new Sqlite(":memory:");
  try {
    for (const prior of migrations.slice(0, upgrade)) {
      for (const statement of prior.sql) sqlite.exec(statement);
    }
    sqlite.exec(`
      INSERT INTO community (id, slug, name, purpose, guidelines, theme, created_at) VALUES
        ('garden', 'garden', 'Garden', 'Grow together', 'Be kind', 'grove', 0),
        ('library', 'library', 'Library', 'Read together', 'Be kind', 'grove', 0);
      INSERT INTO user (id, name, email, status, created_at, updated_at) VALUES
        ('multi', 'Multi', 'multi@example.test', 'active', 0, 0),
        ('single', 'Single', 'single@example.test', 'active', 0, 0),
        ('paused', 'Paused', 'paused@example.test', 'suspended', 0, 0);
      INSERT INTO membership (id, community_id, account_id, display_name, role, status, created_at) VALUES
        ('multi-garden', 'garden', 'multi', 'Multi', 'member', 'active', 0),
        ('multi-library', 'library', 'multi', 'Multi', 'member', 'active', 0),
        ('single-garden', 'garden', 'single', 'Single', 'member', 'active', 0),
        ('single-library', 'library', 'single', 'Single', 'member', 'suspended', 0),
        ('paused-garden', 'garden', 'paused', 'Paused', 'member', 'active', 0),
        ('paused-library', 'library', 'paused', 'Paused', 'member', 'active', 0);
    `);
    for (const statement of migration.sql) sqlite.exec(statement);
    expect(sqlite.prepare("SELECT account_id, membership_id FROM switching_prompt").all()).toEqual([
      { account_id: "multi", membership_id: null },
    ]);
  } finally {
    sqlite.close();
  }
});
