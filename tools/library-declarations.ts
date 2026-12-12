import { readdirSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

/**
 * Lists the errors in a library's emitted declarations, such as an import that does not resolve from where they live.
 *
 * Apps type-check against these declarations, with `skipLibCheck`, so an import that does not resolve there is read
 * as `any` without an error. That happens when TypeScript names a package the library only reaches through another
 * package (pnpm keeps those out of the root node_modules). See "Before Slice 11" in
 * docs/plans/ci-and-monorepo-structure.md.
 */
export function declarationErrors(tsconfigPath: string): string[] {
  const config = ts.getParsedCommandLineOfConfigFile(tsconfigPath, {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
      throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
    },
  });
  const outDir = config?.options.outDir;
  if (config === undefined || outDir === undefined) throw new Error(`${tsconfigPath} names no outDir for declarations.`);
  const declarations = readdirSync(outDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".d.ts"))
    .map((entry) => join(entry.parentPath, entry.name));
  // Check only these declarations, as their consumers would read them, without `skipLibCheck` hiding their errors.
  const program = ts.createProgram({
    rootNames: declarations,
    options: { ...config.options, skipLibCheck: false, noEmit: true, composite: false, incremental: false },
    projectReferences: config.projectReferences ?? [],
  });
  const problems = new Set<string>();
  for (const file of declarations) {
    const source = program.getSourceFile(file);
    if (source === undefined) throw new Error(`${file} is not in the program.`);
    for (const diagnostic of program.getSemanticDiagnostics(source)) {
      const { line } = source.getLineAndCharacterOfPosition(diagnostic.start ?? 0);
      problems.add(`${file}(${line + 1}): ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`);
    }
  }
  return [...problems];
}
