import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Sqlite from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { checkMigrationFolder } from "./migration-journal-folder.ts";

const script = fileURLToPath(new URL("./migration-journal.ts", import.meta.url));
const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const drizzleKit = join(repoRoot, "node_modules", "drizzle-kit", "bin.cjs");

const temporary: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "folkstead-journal-"));
  temporary.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface Entry {
  idx: number;
  version: string;
  when: number;
  tag: string;
  breakpoints: boolean;
}
interface Layout {
  entries: Entry[];
  /** Files under the migrations folder, by relative path. */
  files: Map<string, string>;
  /** Replaces the serialized journal. */
  journalText?: string;
}

const pad = (index: number) => String(index).padStart(4, "0");

function goodLayout(): Layout {
  const entries: Entry[] = [];
  const files = new Map<string, string>();
  ["init", "next", "last"].forEach((name, index) => {
    const tag = `${pad(index)}_${name}`;
    entries.push({ idx: index, version: "6", when: 1000 + index, tag, breakpoints: true });
    files.set(`${tag}.sql`, "SELECT 1;\n");
    files.set(`meta/${pad(index)}_snapshot.json`, JSON.stringify({ id: `id-${index}`, prevId: index === 0 ? "none" : `id-${index - 1}`, tables: {} }));
  });
  return { entries, files };
}

function writeLayout(layout: Layout): string {
  const folder = tempDir();
  mkdirSync(join(folder, "meta"));
  const journal = layout.journalText ?? JSON.stringify({ version: "7", dialect: "sqlite", entries: layout.entries });
  writeFileSync(join(folder, "meta", "_journal.json"), journal);
  for (const [path, text] of layout.files) writeFileSync(join(folder, path), text);
  return folder;
}

function problemsOf(change: (layout: Layout) => void): string[] {
  const layout = goodLayout();
  change(layout);
  return checkMigrationFolder(writeLayout(layout));
}

function entryAt(layout: Layout, index: number): Entry {
  const entry = layout.entries[index];
  if (entry === undefined) throw new Error(`No entry ${index}.`);
  return entry;
}

function snapshotAt(layout: Layout, index: number): Record<string, unknown> {
  const text = layout.files.get(`meta/${pad(index)}_snapshot.json`) ?? "";
  return z.record(z.string(), z.unknown()).parse(JSON.parse(text));
}

describe("migration journal check", () => {
  it("accepts the repository's migrations", () => {
    expect(checkMigrationFolder(join(repoRoot, "apps", "api", "migrations"))).toEqual([]);
  });

  it("accepts a well-formed folder", () => {
    expect(problemsOf(() => undefined)).toEqual([]);
  });

  it("rejects a duplicate idx", () => {
    const problems = problemsOf((layout) => {
      entryAt(layout, 2).idx = 1;
    });
    expect(problems).toContainEqual(expect.stringContaining('Entry at position 2 ("0002_last") has idx 1'));
  });

  it("rejects out-of-order idx values", () => {
    const problems = problemsOf((layout) => {
      const [first, second, third] = layout.entries;
      if (first === undefined || second === undefined || third === undefined) throw new Error("Unexpected layout.");
      layout.entries.splice(0, 3, first, third, second);
    });
    expect(problems).toContainEqual(expect.stringContaining('Entry at position 1 ("0002_last") has idx 2'));
  });

  it("rejects a tag whose number differs from its idx", () => {
    const problems = problemsOf((layout) => {
      entryAt(layout, 1).tag = "0005_next";
      layout.files.delete("0001_next.sql");
      layout.files.set("0005_next.sql", "SELECT 1;\n");
    });
    expect(problems).toEqual([expect.stringContaining('Tag "0005_next" starts with 0005 but its idx is 1')]);
  });

  it("rejects a tag that is not numbered snake case", () => {
    const problems = problemsOf((layout) => {
      entryAt(layout, 1).tag = "next";
      layout.files.delete("0001_next.sql");
      layout.files.set("next.sql", "SELECT 1;\n");
    });
    expect(problems).toContainEqual(expect.stringContaining('Tag "next" must look like'));
  });

  it("rejects a duplicate tag", () => {
    const problems = problemsOf((layout) => {
      entryAt(layout, 2).tag = "0002_next";
      layout.files.delete("0002_last.sql");
      layout.files.set("0002_next.sql", "SELECT 1;\n");
      entryAt(layout, 1).tag = "0002_next";
      layout.files.delete("0001_next.sql");
    });
    expect(problems).toContainEqual(expect.stringContaining('Tag "0002_next" appears more than once'));
  });

  it("rejects a when that does not increase, since the migrator would skip it", () => {
    const problems = problemsOf((layout) => {
      entryAt(layout, 2).when = entryAt(layout, 1).when;
    });
    expect(problems).toEqual([expect.stringMatching(/"0002_last" has when 1001.*not greater.*migrator would skip it/)]);
  });

  it("rejects a missing SQL file", () => {
    const problems = problemsOf((layout) => {
      layout.files.delete("0001_next.sql");
    });
    expect(problems).toEqual(["Missing 0001_next.sql."]);
  });

  it("rejects a missing snapshot", () => {
    const problems = problemsOf((layout) => {
      layout.files.delete("meta/0001_snapshot.json");
    });
    expect(problems).toEqual(["Missing meta/0001_snapshot.json."]);
  });

  it("rejects stray files", () => {
    expect(problemsOf((layout) => layout.files.set("0001_next.sql.orig", "x"))).toEqual([expect.stringContaining("Unexpected file 0001_next.sql.orig")]);
    expect(problemsOf((layout) => layout.files.set("0003_extra.sql", "x"))).toEqual([expect.stringContaining("Unexpected file 0003_extra.sql")]);
    expect(problemsOf((layout) => layout.files.set("meta/0009_snapshot.json", "{}"))).toEqual([expect.stringContaining("Unexpected file meta/0009_snapshot.json")]);
    expect(problemsOf((layout) => layout.files.set("meta/notes.txt", "x"))).toEqual([expect.stringContaining("Unexpected file meta/notes.txt")]);
  });

  it("rejects a broken snapshot chain", () => {
    const problems = problemsOf((layout) => {
      layout.files.set("meta/0002_snapshot.json", JSON.stringify({ ...snapshotAt(layout, 2), prevId: "wrong" }));
    });
    expect(problems).toEqual([expect.stringContaining("meta/0002_snapshot.json has prevId wrong, but the previous snapshot's id is id-1")]);
  });

  it("rejects a repeated snapshot id", () => {
    const problems = problemsOf((layout) => {
      layout.files.set("meta/0002_snapshot.json", JSON.stringify({ ...snapshotAt(layout, 2), id: "id-1" }));
    });
    expect(problems).toContainEqual(expect.stringContaining('Snapshot id "id-1" is used by more than one snapshot'));
  });

  it("rejects a snapshot that is not valid", () => {
    expect(problemsOf((layout) => layout.files.set("meta/0001_snapshot.json", "<<<<<<< HEAD\n{}\n"))).toEqual([expect.stringContaining("meta/0001_snapshot.json is not valid JSON")]);
    expect(problemsOf((layout) => layout.files.set("meta/0001_snapshot.json", "{}"))).toEqual([expect.stringContaining("meta/0001_snapshot.json does not have the expected shape")]);
  });

  it("rejects a journal with the wrong shape", () => {
    const wrongDialect = JSON.stringify({ version: "7", dialect: "postgresql", entries: [] });
    expect(problemsOf((layout) => (layout.journalText = wrongDialect))).toEqual([expect.stringContaining("meta/_journal.json does not have the expected shape")]);
    const noBreakpoints = JSON.stringify({ version: "7", dialect: "sqlite", entries: [{ idx: 0, version: "6", when: 1, tag: "0000_a" }] });
    expect(problemsOf((layout) => (layout.journalText = noBreakpoints))).toEqual([expect.stringContaining("entries.0.breakpoints")]);
    expect(problemsOf((layout) => (layout.journalText = "<<<<<<< HEAD\n{}\n"))).toEqual([expect.stringContaining("meta/_journal.json is not valid JSON")]);
  });

  it("reports a missing journal", () => {
    const folder = tempDir();
    expect(checkMigrationFolder(folder)).toEqual([expect.stringContaining("Missing meta/_journal.json")]);
  });
});

describe("migration journal CLI check", () => {
  const run = (folder: string) => spawnSync(process.execPath, [script, "check", "--folder", folder], { encoding: "utf8" });

  it("exits 0 with a one-line summary for a good folder", () => {
    const result = run(writeLayout(goodLayout()));
    expect(result.stderr).toBe("");
    expect(result.stdout.trim().split("\n")).toHaveLength(1);
    expect(result.stdout).toMatch(/OK.*3 migrations/);
    expect(result.status).toBe(0);
  });

  it("exits 1 and names the problem for a duplicate-numbered journal", () => {
    const layout = goodLayout();
    entryAt(layout, 2).idx = 1;
    const result = run(writeLayout(layout));
    expect(result.stderr).toContain('has idx 1');
    expect(result.status).toBe(1);
  });

  it("checks the repository's folder by default", () => {
    const result = spawnSync(process.execPath, [script, "check"], { cwd: repoRoot, encoding: "utf8" });
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });
});

const header = 'import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";\n';
const schemaOf = (...tables: string[]) => header + tables.join("\n") + "\n";
const simpleTable = (name: string) => `export const ${name} = sqliteTable("${name}", { id: integer("id").primaryKey() });`;
const tableT = (columns: string) => `export const t = sqliteTable("t", { id: integer("id").primaryKey(), ${columns} });`;

function project() {
  const cwd = tempDir();
  symlinkSync(join(repoRoot, "node_modules"), join(cwd, "node_modules"), "junction");
  writeFileSync(join(cwd, ".gitignore"), "node_modules/\n*.db\n");
  writeFileSync(join(cwd, "drizzle.config.ts"), 'import { defineConfig } from "drizzle-kit";\nexport default defineConfig({ dialect: "sqlite", schema: "./schema.ts", out: "./migrations" });\n');
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Journal Test", "-c", "user.email=journal@example.test", "-c", "commit.gpgsign=false", ...args], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  git("init", "--initial-branch=master", "--template=");
  git("config", "core.autocrlf", "false");

  const path = (relative: string) => join(cwd, ...relative.split("/"));
  const write = (relative: string, text: string) => {
    mkdirSync(dirname(path(relative)), { recursive: true });
    writeFileSync(path(relative), text);
  };
  const read = (relative: string) => readFileSync(path(relative), "utf8");
  const generate = (...args: string[]) => {
    const result = spawnSync(process.execPath, [drizzleKit, "generate", "--config", "drizzle.config.ts", ...args], { cwd, encoding: "utf8" });
    expect(result.stderr + result.stdout).not.toMatch(/error/i);
    expect(result.status).toBe(0);
    return result.stdout;
  };
  const commit = (message: string) => {
    git("add", ".");
    git("commit", "-m", message);
  };
  const journalTags = () =>
    z.object({ entries: z.array(z.object({ tag: z.string() })) }).parse(JSON.parse(read("migrations/meta/_journal.json"))).entries.map(({ tag }) => tag);

  /** Runs `build` on a branch, returns the migration files it produced, and puts the working tree back. */
  const capture = (build: () => void) => {
    build();
    const files = new Map<string, string>();
    const collect = (relative: string) => {
      for (const entry of readdirSync(path(relative), { withFileTypes: true })) {
        const child = `${relative}/${entry.name}`;
        if (entry.isDirectory()) collect(child);
        else files.set(child, read(child));
      }
    };
    collect("migrations");
    git("checkout", "--", ".");
    git("clean", "-fdq", "--", "migrations");
    return files;
  };
  const overlay = (files: Map<string, string>) => {
    for (const [relative, text] of files) write(relative, text);
  };
  const renumber = (...args: string[]) => spawnSync(process.execPath, [script, "renumber", "--base", "master", "--folder", "migrations", "--config", "drizzle.config.ts", ...args], { cwd, encoding: "utf8" });
  const problems = () => checkMigrationFolder(path("migrations"));
  return { cwd, git, path, write, read, generate, commit, journalTags, capture, overlay, renumber, problems };
}

function applyMigrations(cwd: string, databaseFile: string): number {
  const sqlite = new Sqlite(databaseFile);
  try {
    migrate(drizzle(sqlite), { migrationsFolder: join(cwd, "migrations") });
    return z.object({ n: z.number() }).parse(sqlite.prepare("SELECT count(*) AS n FROM __drizzle_migrations").get()).n;
  } finally {
    sqlite.close();
  }
}

describe("migration journal renumber", () => {
  it("regenerates a branch's schema migration after master added another", () => {
    const p = project();
    p.write("schema.ts", schemaOf(simpleTable("base")));
    p.generate("--name", "init");
    p.commit("base");
    const branch = p.capture(() => {
      p.write("schema.ts", schemaOf(simpleTable("base"), simpleTable("b")));
      p.generate("--name", "b");
    });
    const branchSql = branch.get("migrations/0001_b.sql");
    expect(branchSql).toContain("CREATE TABLE `b`");
    p.write("schema.ts", schemaOf(simpleTable("base"), simpleTable("a")));
    p.generate("--name", "a");
    p.commit("master adds a");

    p.write("schema.ts", schemaOf(simpleTable("base"), simpleTable("a"), simpleTable("b")));
    p.overlay(branch);
    expect(p.problems()).not.toEqual([]);

    const result = p.renumber();
    expect(result.stderr).toBe("");
    expect(result.stdout).toContain("0002_b");
    expect(result.status).toBe(0);
    expect(p.journalTags()).toEqual(["0000_init", "0001_a", "0002_b"]);
    expect(p.read("migrations/0002_b.sql")).toBe(branchSql);
    expect(p.read("migrations/0001_a.sql")).toContain("CREATE TABLE `a`");
    expect(existsSync(p.path("migrations/0001_b.sql"))).toBe(false);
    expect(p.problems()).toEqual([]);

    const journal = p.read("migrations/meta/_journal.json");
    p.generate("--name", "again");
    expect(p.read("migrations/meta/_journal.json")).toBe(journal);
  });

  it("keeps a data migration's SQL verbatim, even when the journal has conflict markers", () => {
    const p = project();
    p.write("schema.ts", schemaOf(simpleTable("base")));
    p.generate("--name", "init");
    p.commit("base");
    const customSql = "-- Backfill\nINSERT INTO `base` (`id`) VALUES (7);\r\n--> statement-breakpoint\nUPDATE `base` SET `id` = 8 WHERE `id` = 7;   \n";
    const branch = p.capture(() => {
      p.generate("--custom", "--name", "seed");
      p.write("migrations/0001_seed.sql", customSql);
    });
    p.write("schema.ts", schemaOf(simpleTable("base"), simpleTable("a")));
    p.generate("--name", "a");
    p.commit("master adds a");

    p.overlay(branch);
    p.write("migrations/meta/_journal.json", "<<<<<<< HEAD\n{}\n=======\n{}\n>>>>>>> branch\n");

    const result = p.renumber();
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(p.journalTags()).toEqual(["0000_init", "0001_a", "0002_seed"]);
    expect(p.read("migrations/0002_seed.sql")).toBe(customSql);
    expect(existsSync(p.path("migrations/0001_seed.sql"))).toBe(false);
    expect(p.problems()).toEqual([]);
  });

  it("says so when the branch has no migrations", () => {
    const p = project();
    p.write("schema.ts", schemaOf(simpleTable("base")));
    p.generate("--name", "init");
    p.commit("base");
    const result = p.renumber();
    expect(result.stdout).toMatch(/nothing to renumber/i);
    expect(result.status).toBe(0);
  });

  it("flags a regenerated migration that no longer matches the branch's SQL", () => {
    const p = project();
    p.write("schema.ts", schemaOf(simpleTable("base"), tableT("x: text('x'), y: integer('y')")));
    p.generate("--name", "init");
    p.commit("base");
    // Changing a column's type makes drizzle-kit rebuild the table.
    const branch = p.capture(() => {
      p.write("schema.ts", schemaOf(simpleTable("base"), tableT("x: text('x'), y: text('y')")));
      p.generate("--name", "y_text");
    });
    const branchSql = branch.get("migrations/0001_y_text.sql");
    p.write("schema.ts", schemaOf(simpleTable("base"), tableT("x: text('x'), y: integer('y'), z: text('z')")));
    p.generate("--name", "z");
    p.commit("master adds z");

    p.write("schema.ts", schemaOf(simpleTable("base"), tableT("x: text('x'), y: text('y'), z: text('z')")));
    p.overlay(branch);

    const result = p.renumber();
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("0002_y_text");
    expect(result.stderr).toContain("no longer matches");
    expect(p.journalTags()).toEqual(["0000_init", "0001_z", "0002_y_text"]);
    expect(p.read("migrations/0002_y_text.sql.orig")).toBe(branchSql);
    expect(p.read("migrations/0002_y_text.sql")).not.toBe(branchSql);
    expect(p.read("migrations/0002_y_text.sql")).toContain("`z`");
    expect(p.problems()).toEqual([expect.stringContaining("Unexpected file 0002_y_text.sql.orig")]);
  }, 60_000);

  it("orders the renumbered migrations after master's, so an existing database applies them", () => {
    const p = project();
    p.write("schema.ts", schemaOf(simpleTable("base")));
    p.generate("--name", "init");
    p.commit("base");
    const branch = p.capture(() => {
      p.write("schema.ts", schemaOf(simpleTable("base"), simpleTable("b")));
      p.generate("--name", "b");
      p.generate("--custom", "--name", "seed_b");
      p.write("migrations/0002_seed_b.sql", "INSERT INTO `b` (`id`) VALUES (1);\n");
    });
    p.write("schema.ts", schemaOf(simpleTable("base"), simpleTable("a")));
    p.generate("--name", "a");
    p.commit("master adds a");

    // The branch's migrations were generated before master's, so their timestamps are older.
    const database = join(p.cwd, "app.db");
    expect(applyMigrations(p.cwd, database)).toBe(2);

    p.write("schema.ts", schemaOf(simpleTable("base"), simpleTable("a"), simpleTable("b")));
    p.overlay(branch);
    const result = p.renumber();
    expect(result.status).toBe(0);
    expect(p.journalTags()).toEqual(["0000_init", "0001_a", "0002_b", "0003_seed_b"]);

    expect(applyMigrations(p.cwd, database)).toBe(4);
    const sqlite = new Sqlite(database);
    try {
      expect(sqlite.prepare("SELECT id FROM b").all()).toEqual([{ id: 1 }]);
    } finally {
      sqlite.close();
    }
  }, 60_000);
});
