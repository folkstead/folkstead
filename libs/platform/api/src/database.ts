import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import Sqlite from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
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
    migrate(db, { migrationsFolder });
    return { db, close: () => sqlite.close() };
  } catch (error) {
    sqlite.close();
    throw error;
  }
}
