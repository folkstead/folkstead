import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { declarationErrors } from "./library-declarations.ts";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const temporary: string[] = [];
afterEach(() => {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A library under the repository, so its declarations resolve packages from the root node_modules as real ones do. */
function library(declarations: Record<string, string>): string {
  mkdirSync(join(repoRoot, "dist"), { recursive: true });
  const dir = mkdtempSync(join(repoRoot, "dist", "declarations-spec-"));
  temporary.push(dir);
  writeFileSync(join(dir, "tsconfig.json"), JSON.stringify({ compilerOptions: { module: "NodeNext", types: [], outDir: "out" }, files: [] }));
  mkdirSync(join(dir, "out", "src"), { recursive: true });
  for (const [name, text] of Object.entries(declarations)) writeFileSync(join(dir, "out", "src", name), text);
  return join(dir, "tsconfig.json");
}

describe("declarationErrors", () => {
  it("accepts declarations whose imports resolve", () => {
    const tsconfig = library({
      "index.d.ts": 'export { Page } from "./page.js";\n',
      "page.d.ts": 'export declare function Page(): import("react").ReactNode;\n',
    });
    expect(declarationErrors(tsconfig)).toEqual([]);
  });

  it("reports a package only another package depends on, and a missing local file", () => {
    const tsconfig = library({
      "routes.d.ts": 'export declare const history: import("@tanstack/history").RouterHistory;\nexport { gone } from "./gone.js";\n',
    });
    const problems = declarationErrors(tsconfig);
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/routes\.d\.ts\(1\): Cannot find module '@tanstack\/history'/);
    expect(problems[1]).toMatch(/routes\.d\.ts\(2\): Cannot find module '\.\/gone\.js'/);
  });
});
