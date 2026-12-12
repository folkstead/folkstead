import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const journalSchema = z.object({
  version: z.string(),
  dialect: z.literal("sqlite"),
  entries: z.array(z.object({ idx: z.number().int(), version: z.string(), when: z.number().int(), tag: z.string(), breakpoints: z.boolean() })),
});
// Only the chain is checked; drizzle-kit owns the rest of a snapshot.
const snapshotSchema = z.looseObject({ id: z.string(), prevId: z.string() });

type Parsed<T> = { value: T } | { problem: string };

function readJson<T>(file: string, label: string, schema: z.ZodType<T>): Parsed<T> {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return { problem: `Missing ${label}.` };
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { problem: `${label} is not valid JSON (merge conflict markers left behind?).` };
  }
  const parsed = schema.safeParse(json);
  if (parsed.success) return { value: parsed.data };
  return { problem: `${label} does not have the expected shape: ${parsed.error.issues.map((issue) => `${issue.path.join(".")} ${issue.message}`).join("; ")}.` };
}

const pad = (index: number) => String(index).padStart(4, "0");

/**
 * Problems in a drizzle migrations folder, empty when it is sound. The migrator applies a journal entry
 * only when its `when` is newer than the last one applied, so the journal order is part of the data.
 */
export function checkMigrationFolder(folder: string): string[] {
  const journal = readJson(join(folder, "meta", "_journal.json"), "meta/_journal.json", journalSchema);
  if ("problem" in journal) return [journal.problem];
  const { entries } = journal.value;
  const problems: string[] = [];

  const tags = new Set<string>();
  entries.forEach((entry, position) => {
    if (entry.idx !== position) {
      problems.push(
        `Entry at position ${position} ("${entry.tag}") has idx ${entry.idx}; the idx must equal the position. ` +
          'Duplicate or out-of-order numbers come from merging branches that each added a migration; run "pnpm db:renumber" after rebasing.',
      );
    }
    const prefix = /^(\d{4})_[a-z0-9_]+$/.exec(entry.tag)?.[1];
    if (prefix === undefined) problems.push(`Tag "${entry.tag}" must look like 0000_snake_case_name.`);
    else if (Number(prefix) !== entry.idx) problems.push(`Tag "${entry.tag}" starts with ${prefix} but its idx is ${entry.idx}.`);
    if (tags.has(entry.tag)) problems.push(`Tag "${entry.tag}" appears more than once.`);
    tags.add(entry.tag);
    const previous = entries[position - 1];
    if (previous !== undefined && entry.when <= previous.when) {
      problems.push(
        `Entry "${entry.tag}" has when ${entry.when}, which is not greater than the previous entry's ${previous.when}. ` +
          "The migrator would skip it on any database that already applied the previous migration.",
      );
    }
  });

  const sqlFiles = new Set(entries.map(({ tag }) => `${tag}.sql`));
  const snapshotFiles = new Set(entries.map(({ idx }) => `${pad(idx)}_snapshot.json`));
  for (const name of sqlFiles) if (!existsSync(join(folder, name))) problems.push(`Missing ${name}.`);
  for (const name of readdirSync(folder)) {
    if (name !== "meta" && !sqlFiles.has(name)) problems.push(`Unexpected file ${name}; only the journal's migrations belong in the migrations folder.`);
  }
  for (const name of readdirSync(join(folder, "meta"))) {
    if (name !== "_journal.json" && !snapshotFiles.has(name)) problems.push(`Unexpected file meta/${name}; only the journal and its snapshots belong in meta.`);
  }

  const idOwners = new Map<string, string[]>();
  let previousId: string | undefined;
  for (const name of snapshotFiles) {
    const label = `meta/${name}`;
    const snapshot = readJson(join(folder, "meta", name), label, snapshotSchema);
    if ("problem" in snapshot) {
      problems.push(snapshot.problem);
      previousId = undefined;
      continue;
    }
    const { id, prevId } = snapshot.value;
    if (previousId !== undefined && prevId !== previousId) {
      problems.push(`${label} has prevId ${prevId}, but the previous snapshot's id is ${previousId}. Regenerate the migration with drizzle-kit; never edit snapshots by hand.`);
    }
    idOwners.set(id, [...(idOwners.get(id) ?? []), label]);
    previousId = id;
  }
  for (const [id, owners] of idOwners) {
    if (owners.length > 1) problems.push(`Snapshot id "${id}" is used by more than one snapshot (${owners.join(", ")}).`);
  }
  return problems;
}

export interface RenumberOptions {
  /** Git ref holding the migrations to build on, such as origin/master. */
  base: string;
  /** The migrations folder, relative to the working directory (the repository root). */
  folder: string;
  /** The drizzle-kit config, relative to the working directory. */
  config: string;
}

export interface RenumberResult {
  renumbered: { from: string; to: string }[];
  /** New tags whose regenerated SQL differs from the branch's; the branch's SQL is saved beside it as `.sql.orig`. */
  differing: string[];
  /** Problems the check found in the finished folder. */
  problems: string[];
}

const drizzleKit = fileURLToPath(new URL("../node_modules/drizzle-kit/bin.cjs", import.meta.url));

function readJournalTags(folder: string): string[] {
  return journalSchema.parse(JSON.parse(readFileSync(join(folder, "meta", "_journal.json"), "utf8"))).entries.map(({ tag }) => tag);
}

const sameSql = (a: string, b: string) => {
  const normalize = (sql: string) => sql.replace(/\r\n/g, "\n").split("\n").map((line) => line.trimEnd()).join("\n").trimEnd();
  return normalize(a) === normalize(b);
};

/**
 * Replays the branch's migrations on top of the base folder, using drizzle-kit so numbering, `when`, and snapshots are
 * correct. Run it after rebasing, with the schema already merged. It changes files, not the git index.
 */
export function renumberMigrations({ base, folder, config }: RenumberOptions): RenumberResult {
  const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });
  const gitFolder = posix.normalize(folder.replaceAll("\\", "/")).replace(/\/$/, "");

  const baseTags = new Set(journalSchema.parse(JSON.parse(git("show", `${base}:./${gitFolder}/meta/_journal.json`))).entries.map(({ tag }) => tag));
  const branch = readdirSync(folder)
    .filter((name) => name.endsWith(".sql") && !baseTags.has(name.slice(0, -".sql".length)))
    .map((name) => {
      const parts = /^(\d{4})_(.+)\.sql$/.exec(name);
      if (parts?.[1] === undefined || parts[2] === undefined) throw new Error(`Cannot renumber ${name}; expected a name like 0034_description.sql.`);
      return { name, from: name.slice(0, -".sql".length), number: Number(parts[1]), suffix: parts[2], sql: readFileSync(join(folder, name), "utf8") };
    })
    .sort((a, b) => a.number - b.number || (a.name < b.name ? -1 : 1));
  if (branch.length === 0) return { renumbered: [], differing: [], problems: [] };

  // Back to the base folder: its files from git, without the branch's migrations or snapshots.
  const baseFiles = git("ls-tree", "-r", "--name-only", "-z", base, "--", gitFolder).split("\0").filter(Boolean);
  for (const { name } of branch) rmSync(join(folder, name));
  for (const name of readdirSync(join(folder, "meta"))) {
    if (!baseFiles.includes(`${gitFolder}/meta/${name}`)) rmSync(join(folder, "meta", name));
  }
  for (const file of baseFiles) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, git("show", `${base}:./${file}`));
  }

  const generate = (...args: string[]) => {
    // The schema imports workspace libraries; the condition resolves them to source rather than to a stale build.
    const result = spawnSync(process.execPath, ["--conditions=folkstead-source", drizzleKit, "generate", "--config", config, ...args], { stdio: "inherit" });
    if (result.status !== 0) throw new Error(`drizzle-kit generate ${args.join(" ")} failed${result.status === null ? "" : ` with exit code ${result.status}`}.`);
  };
  const renumbered: RenumberResult["renumbered"] = [];
  const differing: string[] = [];
  for (const { from, suffix, sql } of branch) {
    const before = readJournalTags(folder).length;
    generate("--name", suffix);
    const regenerated = readJournalTags(folder).length > before;
    if (!regenerated) generate("--custom", "--name", suffix);
    const to = readJournalTags(folder).at(-1);
    if (to === undefined) throw new Error("drizzle-kit did not add a migration.");
    const file = join(folder, `${to}.sql`);
    if (!regenerated) {
      writeFileSync(file, sql);
    } else if (!sameSql(readFileSync(file, "utf8"), sql)) {
      writeFileSync(`${file}.orig`, sql);
      differing.push(to);
    }
    renumbered.push({ from, to });
  }
  return { renumbered, differing, problems: differing.length === 0 ? checkMigrationFolder(folder) : [] };
}
