import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/*
 * What the browser downloads before the first page shows: every module `main.tsx` reaches through static imports. The
 * development server serves each module on its own, so a static import of an area library's full entry (`index.ts`)
 * would download that whole area at start. The app reaches area libraries through their `shell.ts`, and each area's
 * pages only through an `import()`.
 */

const repository = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

/** The areas' full entries, which only on-demand code may import. */
const areaEntries = ["chat", "meetups", "discussions", "members", "profile-dates", "community-admin", "messaging", "usual-times"]
  .map((library) => `libs/${library}/web/src/index.ts`);

/** The modules each area, and Home's required-profile card, download on demand, by library. */
const onDemandModules: Readonly<Record<string, readonly string[]>> = {
  chat: ["chat-pages.tsx", "chat-frame.tsx", "chat-home.tsx", "direct-messages.tsx"],
  meetups: ["meetups-pages.tsx", "poll-pages.tsx", "meetups-home.tsx", "attendance-privacy.tsx", "device-calendar/use-device-calendar.ts"],
  discussions: ["discussions-pages.tsx", "discussions-home.tsx"],
  members: ["members-pages.tsx", "member-profile-pages.tsx"],
  "profile-dates": ["profile-pages.tsx", "required-profile.tsx"],
  "community-admin": ["admin-pages.tsx"],
  "usual-times": ["usual-times-pages.tsx", "available-to-call.tsx"],
};
/** The app's own pages that few visits open: staff pages, which members never download, and guided setup. */
const appPages = ["apps/web/src/routes/staff-reports.tsx", "apps/web/src/routes/staff-communities.tsx", "apps/web/src/routes/setup.tsx"];

/** A file for an import, trying the extensions TypeScript and Vite try. Undefined for a package or a stylesheet. */
function fileFor(from: string, specifier: string): string | undefined {
  const aliases: [RegExp, string][] = [
    [/^#([^/]+)\/web\/shell$/, "libs/$1/web/src/shell"],
    [/^#contracts\/(.+)$/, "libs/contracts/src/$1"],
    [/^#(.+)$/, "libs/$1/src/index"],
    [/^@folkstead\/contracts\/(.+)$/, "libs/contracts/src/$1"],
    [/^@folkstead\/ui\/(.+)$/, "libs/ui/src/$1"],
  ];
  const alias = aliases.find(([pattern]) => pattern.test(specifier));
  let base: string;
  if (alias) base = join(repository, specifier.replace(alias[0], alias[1]));
  else if (specifier.startsWith(".")) base = resolve(dirname(from), specifier);
  else return undefined;
  const candidates = [base, base.replace(/\.js$/, ".ts"), base + ".ts", base + ".tsx", join(base, "index.ts")];
  const found = candidates.find((candidate) => /\.tsx?$/.test(candidate) && existsSync(candidate));
  if (found === undefined && !/\.css$/.test(base)) throw new Error(`Cannot find ${specifier} from ${relative(repository, from)}`);
  return found;
}

const typeOnly = (names: ts.NamedImportBindings | ts.NamedExportBindings | undefined) =>
  names !== undefined && "elements" in names && names.elements.length > 0 && names.elements.every((element) => element.isTypeOnly);

/** A module's static imports and re-exports that stay in the built code, and the modules it imports on demand. */
function importsOf(file: string) {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const statics: string[] = [];
  const dynamics: string[] = [];
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const clause = statement.importClause;
      if (clause?.isTypeOnly || (clause !== undefined && clause.name === undefined && typeOnly(clause.namedBindings))) continue;
      statics.push(statement.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)) {
      if (statement.isTypeOnly || typeOnly(statement.exportClause)) continue;
      statics.push(statement.moduleSpecifier.text);
    }
  }
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [argument] = node.arguments;
      if (argument !== undefined && ts.isStringLiteral(argument)) dynamics.push(argument.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { statics, dynamics };
}

/** Every module a download that starts at `entry` reaches through static imports, the packages it names, and the modules it imports on demand. */
function download(entry: string) {
  const reached = new Set<string>();
  const packages = new Set<string>();
  const onDemand = new Set<string>();
  const queue = [join(repository, entry)];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (reached.has(file)) continue;
    reached.add(file);
    const { statics, dynamics } = importsOf(file);
    for (const specifier of statics) {
      const next = fileFor(file, specifier);
      if (next !== undefined) queue.push(next);
      else if (!specifier.startsWith(".") && !specifier.startsWith("virtual:")) packages.add(specifier);
    }
    for (const specifier of dynamics) {
      const next = fileFor(file, specifier);
      if (next !== undefined) onDemand.add(relative(repository, next).replaceAll("\\", "/"));
    }
  }
  return { files: [...reached].map((file) => relative(repository, file).replaceAll("\\", "/")), packages: [...packages], onDemand };
}

describe("the first download", () => {
  const bundle = download("apps/web/src/main.tsx");

  it("reaches no area's full entry", () => {
    expect(bundle.files.filter((file) => areaEntries.includes(file))).toEqual([]);
  });

  it("reaches no module an area downloads on demand, no staff page, and no setup page", () => {
    const later = [...Object.entries(onDemandModules).flatMap(([library, modules]) => modules.map((module) => `libs/${library}/web/src/${module}`)), ...appPages];
    expect(bundle.files.filter((file) => later.includes(file))).toEqual([]);
  });

  it.each(Object.entries(onDemandModules))("imports each of %s's on-demand modules with import()", (library, modules) => {
    for (const module of modules) {
      const file = `libs/${library}/web/src/${module}`;
      expect(existsSync(join(repository, file))).toBe(true);
      expect(bundle.onDemand).toContain(file);
    }
  });

  it("reaches no profile-dates contracts, which check phone numbers with a large package", () => {
    expect(bundle.files.filter((file) => file.startsWith("libs/profile-dates/contracts/"))).toEqual([]);
  });

  it("imports the staff and setup pages with import()", () => {
    for (const file of appPages) expect(bundle.onDemand).toContain(file);
  });

  it("names none of the large packages that only on-demand code uses", () => {
    const large = /^(react-markdown|remark-|unified|micromark|mdast|@dnd-kit\/|@ebarooni\/capacitor-calendar|libphonenumber-js)/;
    expect(bundle.packages.filter((name) => large.test(name))).toEqual([]);
  });
});

describe("opening Chat", () => {
  it("downloads nothing of Meetups beyond what the first download has, so a card's time and status cost no Meetups page", () => {
    const first = new Set(download("apps/web/src/main.tsx").files);
    const chat = download("libs/chat/web/src/chat-pages.tsx").files;
    expect(chat.filter((file) => file.startsWith("libs/meetups/") && !first.has(file))).toEqual([]);
  });
});
