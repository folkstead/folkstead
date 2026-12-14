import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import Sqlite from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { comparableDisplayName } from "./display-names.js";

/** The Nest token for the app's database. */
export const DATABASE = Symbol("database");

/**
 * The database as a feature sees it: the query builders, without the relational schema that only the app knows.
 * The app's database, typed with every table, is assignable to it.
 */
export type Database = BetterSQLite3Database<Record<string, unknown>>;

/** An opened database: drizzle typed with `TSchema`, over the better-sqlite3 connection it closes. */
export interface OpenedDatabase<TSchema extends Record<string, unknown>> {
  db: BetterSQLite3Database<TSchema> & { $client: Sqlite.Database };
  close: () => void;
}

function migrateDatabase(sqlite: Sqlite.Database, migrationsFolder: string) {
  const migrations = readMigrationFiles({ migrationsFolder });
  sqlite.exec("CREATE TABLE IF NOT EXISTS __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
  const newest = sqlite.prepare<[], number | null>("SELECT max(created_at) FROM __drizzle_migrations").pluck();
  const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
  const pending = () => {
    const current = newest.get() ?? 0;
    return migrations.filter(({ folderMillis }) => folderMillis > current);
  };
  const needsRebuild = (statement: string) => /^\s*PRAGMA foreign_keys\s*=\s*OFF\s*;/i.test(statement);
  const apply = sqlite.transaction((disableForeignKeys: boolean) => {
    for (const migration of pending()) {
      for (const statement of migration.sql) sqlite.exec(statement);
      record.run(migration.hash, migration.folderMillis);
    }
    if (disableForeignKeys && sqlite.prepare("SELECT 1 FROM pragma_foreign_key_check LIMIT 1").get()) {
      throw new Error("Database migration left invalid foreign keys.");
    }
  });

  // A parent table rebuild must avoid both constraint failures and cascades. SQLite ignores foreign_keys inside a transaction.
  const disableForeignKeys = pending().some(({ sql }) => sql.some(needsRebuild));
  if (disableForeignKeys) sqlite.pragma("foreign_keys = OFF");
  try {
    apply.immediate(disableForeignKeys);
  } finally {
    if (disableForeignKeys) sqlite.pragma("foreign_keys = ON");
  }
}

/**
 * Opens the database and applies the migrations, which the app keeps in apps/api/migrations (read from the working
 * directory, which is the repository or release root). `schema` gives authentication its tables.
 */
export function openDatabase<TSchema extends Record<string, unknown>>(path: string, schema: TSchema): OpenedDatabase<TSchema> {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Sqlite(path, { timeout: 5_000 });
  try {
    sqlite.pragma("foreign_keys = ON");
    sqlite.pragma("journal_mode = WAL");
    sqlite.function("activity_name", { deterministic: true }, (name: unknown) => typeof name === "string" ? comparableDisplayName(name) : null);
    const db = drizzle(sqlite, { schema });
    const migrationsFolder = resolve("apps/api/migrations");
    migrateDatabase(sqlite, migrationsFolder);
    return { db, close: () => sqlite.close() };
  } catch (error) {
    sqlite.close();
    throw error;
  }
}
