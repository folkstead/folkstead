import { readdirSync } from "node:fs";
import { parseArgs } from "node:util";
import { checkMigrationFolder, renumberMigrations } from "./migration-journal-folder.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { base: { type: "string" }, folder: { type: "string" }, config: { type: "string" } },
});
const [command] = positionals;
const { base = "origin/master", folder = "apps/api/migrations", config = "apps/api/drizzle.config.ts" } = values;

function main(): number {
  if (command === "check") {
    const problems = checkMigrationFolder(folder);
    for (const problem of problems) console.error(problem);
    if (problems.length > 0) return 1;
    console.log(`Migration journal OK: ${readdirSync(folder).filter((name) => name.endsWith(".sql")).length} migrations in ${folder}.`);
    return 0;
  }
  if (command === "renumber") {
    const { renumbered, differing, problems } = renumberMigrations({ base, folder, config });
    if (renumbered.length === 0) {
      console.log(`Nothing to renumber: ${folder} has no migrations that ${base} lacks.`);
      return 0;
    }
    for (const { from, to } of renumbered) console.log(`${from} -> ${to}`);
    if (differing.length > 0) {
      console.error(
        `\nThe branch's SQL no longer matches the schema on ${base} for: ${differing.join(", ")}.\n` +
          "The branch's migration no longer matches what drizzle-kit generates now (for example, both branches changed the same table).\n" +
          "Review each regenerated .sql, carry over any hand-written statements from its .sql.orig, then delete the .orig file.\n" +
          "Later branch migrations kept their own SQL; remove any schema change in them that a regenerated file now already makes.",
      );
      return 1;
    }
    for (const problem of problems) console.error(problem);
    if (problems.length > 0) return 1;
    console.log(`\nRenumbered ${renumbered.length} migration(s). Review the result, then git add ${folder}.`);
    return 0;
  }
  console.error("Usage: migration-journal.ts check [--folder <dir>] | renumber [--base <ref>] [--folder <dir>] [--config <file>]");
  return 1;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
