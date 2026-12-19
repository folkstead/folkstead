import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import nx from "@nx/eslint-plugin";
import tseslint from "typescript-eslint";
// Node reads this TypeScript file as it is; it imports nothing but zod.
import { featureRecords } from "./libs/contracts/src/features.ts";

/** Text that starts with a working-on-it word and ends with an ellipsis. */
const loadingText = String.raw`=/^\s*(Loading|Checking|Searching|Opening|Sending)\b[^]*(…|\.\.\.)\s*$/`;

/**
 * Which layers each layer may import, by the `layer:*` tags in each project.json.
 * Projects reach each other through an alias, never a relative path; the only
 * relative imports between projects are the existing ones listed in `allow`
 * below, each limited to the folder that has it. See Slice 9 in
 * docs/plans/ci-and-monorepo-structure.md.
 */
const layers = {
  web: ["web", "ui", "contracts"],
  api: ["api", "contracts"],
  e2e: ["e2e", "contracts"],
  native: ["native"],
  ui: ["ui"],
  contracts: ["contracts"],
  tools: ["tools"],
  deploy: ["deploy"]
};

/**
 * Feature libraries (`libs/<feature>/{web,api,contracts}`, tagged `feature:<name>`) reach their own feature's libraries and the
 * shared ones (`scope:shared`: contracts, ui, platform, and messaging). Each library is imported only through the aliases
 * in tsconfig.base.json, which name its entry files, since relative imports between projects are rejected. Shared
 * libraries reach only shared libraries. Apps compose features, so they reach any library. See Slice 10 in
 * docs/plans/ci-and-monorepo-structure.md and Slice 11 in docs/plans/community-features.md.
 *
 * `core` holds what is always on (decision 2 in docs/plans/community-features.md): membership and Home, a member's profile
 * and its fields, invitations, Admin, and usual times. Each lists the core libraries it builds on, and none reaches an
 * optional feature, so core works with every switch off. A switch that lives in a core library (Members Directory,
 * Celebrations, Available to Call) is checked by that library.
 */
const core = {
  communities: [],
  "usual-times": [],
  "profile-dates": [],
  members: ["profile-dates"],
  invitations: ["communities"],
  "community-admin": ["communities", "invitations", "members", "profile-dates"]
};

/**
 * `features` holds the optional main areas. Each builds on core, and reaches another optional feature only where a feature
 * record in libs/contracts/src/features.ts declares a `requires` (decision 17); `declaredRequires` below rejects any other
 * entry. Chat reaches Meetups because Attendance Notices, a part of Chat, requires Meetups. Anything else between features
 * goes through an extension point, which the app wires.
 *
 * A sub-feature's libraries carry their main area's tag: Direct Messages (`libs/direct-messages`) is tagged `feature:chat`,
 * since it nests under Chat and its pages are Chat's (decision 5).
 *
 * An extra (decision 17) is a feature whose libraries are all tagged `kind:extra`: it may import only shared libraries and
 * its own, so it reaches core only through the extension points core offers, and the app composes it in. Usual Times is
 * core and also holds the extra Available to Call, so it is listed in `core` and keeps the extras rule.
 */
const features = {
  discussions: [],
  meetups: [],
  chat: ["meetups"]
};

/** The library that holds a main feature, where it is not named for the feature. */
const featureLibraries = { "members-directory": "members", "available-to-call": "usual-times" };

/** Rejects an entry in `features` that no feature record declares as a `requires`, read between the libraries that hold the two features. */
function declaredRequires() {
  const records = new Map(featureRecords.map((record) => [record.id, record]));
  const library = (id) => {
    let record = records.get(id);
    while (record?.parent) record = records.get(record.parent);
    if (!record) throw new Error(`Feature "${id}" has no record in libs/contracts/src/features.ts.`);
    return featureLibraries[record.id] ?? record.id;
  };
  const declared = new Set(featureRecords.flatMap((record) => record.requires.map((required) => `${library(record.id)} -> ${library(required)}`)));
  for (const [feature, reaches] of Object.entries(features)) {
    for (const target of reaches) {
      if (!declared.has(`${feature} -> ${target}`)) {
        throw new Error(`eslint.config.mjs lets "${feature}" import "${target}", but no feature record declares that as a requires. Declare it in libs/contracts/src/features.ts, or use an extension point.`);
      }
    }
  }
}
declaredRequires();

/** The features whose libraries are all tagged `kind:extra`, read from the project files. */
function extraFeatures() {
  const tagged = new Map();
  for (const file of globSync("libs/*/*/project.json", { cwd: import.meta.dirname })) {
    const { tags = [] } = JSON.parse(readFileSync(join(import.meta.dirname, file), "utf8"));
    for (const tag of tags) {
      if (!tag.startsWith("feature:")) continue;
      const name = tag.slice("feature:".length);
      const states = tagged.get(name) ?? [];
      states.push(tags.includes("kind:extra"));
      tagged.set(name, states);
    }
  }
  const extras = [];
  for (const [name, states] of tagged) {
    if (!states.includes(true)) continue;
    if (states.includes(false)) throw new Error(`Feature "${name}" tags only some of its libraries kind:extra; tag all of them or none.`);
    if (name in features) throw new Error(`Feature "${name}" is an extra (kind:extra) and must not have an entry in the features map in eslint.config.mjs.`);
    if ((core[name] ?? []).length > 0) throw new Error(`Feature "${name}" is an extra (kind:extra) and must not build on another library in the core map in eslint.config.mjs.`);
    extras.push(name);
  }
  return extras;
}
const extras = extraFeatures();

/** The module boundary rule, allowing only the given relative imports (regular expressions) into other projects. */
const boundaries = (...allow) => ({
  "@nx/enforce-module-boundaries": ["error", {
    allow,
    depConstraints: [
      ...Object.entries(layers).map(([layer, reaches]) => ({
        sourceTag: `layer:${layer}`,
        onlyDependOnLibsWithTags: reaches.map((target) => `layer:${target}`)
      })),
      { sourceTag: "scope:shared", onlyDependOnLibsWithTags: ["scope:shared"] },
      ...Object.entries(core).map(([library, reaches]) => ({
        sourceTag: `feature:${library}`,
        onlyDependOnLibsWithTags: ["scope:shared", ...[library, ...reaches].map((target) => `feature:${target}`)]
      })),
      ...Object.entries(features).map(([feature, reaches]) => ({
        sourceTag: `feature:${feature}`,
        onlyDependOnLibsWithTags: ["scope:shared", ...[...Object.keys(core), feature, ...reaches].map((target) => `feature:${target}`)]
      })),
      ...extras.map((extra) => ({ sourceTag: `feature:${extra}`, onlyDependOnLibsWithTags: ["scope:shared", `feature:${extra}`] }))
    ]
  }]
});

/** The API and browser tests run on Node without alias rewriting, so they reach contracts by relative path. */
const contractsByPath = String.raw`^(\.\./)+libs/contracts/src/`;

/**
 * Type-aware rules read each file through the first listed TypeScript project that contains it, and a project contains
 * the library source it imports. So each library's files are read through that library's own tsconfig.json; otherwise
 * a feature library listed earlier (such as `members` before `platform`) would read a shared file without that
 * library's own declarations, such as `libs/platform/web/src/env.d.ts`. Each app's files are read through the app's own
 * tsconfig.json too: listed after every library, an app file would otherwise build each library's program first, and
 * linting the web app ran out of memory once Discussions and Direct Messages became libraries.
 */
const libraryProjects = globSync(["libs/*/*/tsconfig.json", "apps/*/tsconfig.json"], { cwd: import.meta.dirname }).map((path) => path.replaceAll("\\", "/").replace(/\/tsconfig\.json$/, ""))
  .map((library) => ({
    files: [library + "/**/*.ts", library + "/**/*.tsx"],
    languageOptions: { parserOptions: { project: ["./" + library + "/tsconfig.json"] } }
  }));

// Loading is shown with a spinner or skeleton, never with words. See docs/ui-style-guide.md, Feedback and States.
const feedbackSyntax = [...["JSXText[value", "Literal[value", "TemplateElement[value.raw"].map((node) => ({
  selector: node + loadingText + "]",
  message: "Do not show loading text such as \"Loading…\". Use Spinner, Skeleton, or Button pending, and give it an accessible label (docs/ui-style-guide.md, Feedback and States)."
})), {
  selector: "JSXOpeningElement[name.name=\"p\"] > JSXAttribute[name.name=\"className\"] > Literal[value=/^error( |$)/]",
  message: "Use InlineError from @folkstead/ui/controls for inline errors (docs/ui-style-guide.md, Feedback and States)."
}];

/**
 * Route hooks resolve against the router the app registers, which a library cannot see, so in a library they return
 * `any` unless they are given the route's own router type (`OwnRouter` in #platform/web).
 */
const routeHooks = "/^use(LoaderData|LoaderDeps|RouteContext|Params|Search|Match)$/";
const routeHookSyntax = [
  "CallExpression[callee.type=\"MemberExpression\"][callee.property.name=" + routeHooks + "]:not([typeArguments])",
  "CallExpression[callee.type=\"Identifier\"][callee.name=" + routeHooks + "]:not([typeArguments])"
].map((selector) => ({
  selector,
  message: "Give library route hooks the route's own router type, for example route.useLoaderData<OwnRouter<typeof route>>() (OwnRouter from #platform/web)."
}));

const noApps = { regex: "^(\\.\\./)+apps/", message: "Libraries must not import from apps." };
const specsOnly = { name: "#platform/api-testing", message: "Only specs may import #platform/api-testing." };

export default tseslint.config(
  { ignores: ["dist/**", ".nx/**", "playwright-report/**", "test-results/**", "apps/native/android/**"] },
  {
    files: ["**/*.ts", "**/*.tsx"],
    extends: tseslint.configs.recommendedTypeChecked,
    languageOptions: { parserOptions: { project: ["./libs/*/tsconfig.json", "./libs/*/*/tsconfig.json", "./apps/*/tsconfig.json", "./tools/tsconfig.json"] } },
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "error" },
    plugins: { "@nx": nx },
    rules: {
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/no-unsafe-type-assertion": "error",
      "@typescript-eslint/consistent-type-imports": "error",
      ...boundaries()
    }
  },
  { files: ["deploy/gce/**/*.ts"], languageOptions: { parserOptions: { project: "./deploy/gce/tsconfig.json" } } },
  { files: ["deploy/vps/**/*.ts"], languageOptions: { parserOptions: { project: "./deploy/vps/tsconfig.json" } } },
  ...libraryProjects,
  { files: ["apps/api/**/*.ts"], rules: boundaries(contractsByPath) },
  // The browser tests also serve the web app through its Vite config.
  { files: ["apps/web-e2e/**/*.ts"], rules: boundaries(contractsByPath, String.raw`^\.\./web/vite\.config\.js$`) },
  // The web build reads the release history kept with the tools; app source does not import tools.
  { files: ["apps/web/vite.config.ts"], rules: boundaries(String.raw`^\.\./\.\./tools/app-version-history\.ts$`) },
  {
    files: ["apps/web/src/**/*.tsx", "libs/ui/src/**/*.tsx", "libs/*/web/src/**/*.tsx"],
    ignores: ["**/*.spec.tsx"],
    rules: { "no-restricted-syntax": ["error", ...feedbackSyntax] }
  },
  {
    files: ["libs/*/web/src/**/*.ts", "libs/*/web/src/**/*.tsx"],
    ignores: ["**/*.spec.ts", "**/*.spec.tsx"],
    rules: { "no-restricted-syntax": ["error", ...feedbackSyntax, ...routeHookSyntax] }
  },
  {
    // The web app reaches shared libraries through their aliases, not by relative path.
    files: ["apps/web/**/*.ts", "apps/web/**/*.tsx"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{
        regex: "^(\\.\\./)+libs/",
        message: "Import shared code through its alias in tsconfig.base.json, not a relative path into libs."
      }] }]
    }
  },
  {
    // Libraries stay independent of the apps that use them.
    files: ["libs/**/*.ts", "libs/**/*.tsx"],
    rules: { "no-restricted-imports": ["error", { patterns: [noApps] }] }
  },
  {
    // The feature test app stands in for sign-in, so only specs may use it.
    files: ["libs/**/*.ts"],
    ignores: ["**/*.spec.ts"],
    rules: { "no-restricted-imports": ["error", { patterns: [noApps], paths: [specsOnly] }] }
  },
  { files: ["apps/api/**/*.ts"], ignores: ["**/*.spec.ts"], rules: { "no-restricted-imports": ["error", { paths: [specsOnly] }] } }
);
