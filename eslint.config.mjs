import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import nx from "@nx/eslint-plugin";
import tseslint from "typescript-eslint";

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
 * Feature libraries (`libs/<feature>/{web,api,contracts}`, tagged `feature:<name>`) reach their own feature's
 * libraries and the shared ones (`scope:shared`). A feature that needs another feature lists it here, and reaches
 * it through that feature's entry point: each library is imported only through the aliases in tsconfig.base.json,
 * which name its entry files, since relative imports between projects are rejected. Shared libraries reach only
 * shared libraries. Apps compose features, so they reach any library. See Slice 10 in
 * docs/plans/ci-and-monorepo-structure.md.
 *
 * An extra (decision 17 in docs/plans/community-features.md) is a feature whose libraries are all tagged
 * `kind:extra`. It has no entry here: an extra may import only shared libraries and its own, so it reaches core only
 * through the extension points core offers, and the app composes it in. A feature that already imports an extra
 * (Meetups and Usual Times) keeps its entry above until that import is removed.
 */
const features = {
  "members": ["profile-dates"],
  "profile-dates": ["members"],
  communities: [],
  discussions: ["messaging"],
  messaging: [],
  "direct-messages": ["messaging"],
  meetups: ["communities", "direct-messages", "usual-times", "messaging"],
  invitations: ["chat", "communities"],
  "community-admin": ["chat", "communities", "invitations", "members", "profile-dates"],
  chat: ["communities", "direct-messages", "discussions", "meetups", "members", "messaging", "profile-dates"]
};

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
      ...Object.entries(features).map(([feature, reaches]) => ({
        sourceTag: `feature:${feature}`,
        onlyDependOnLibsWithTags: ["scope:shared", ...[feature, ...reaches].map((target) => `feature:${target}`)]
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
    languageOptions: { parserOptions: { project: ["./libs/*/tsconfig.json", "./libs/*/*/tsconfig.json", "./apps/*/tsconfig.json", "./tools/tsconfig.json", "./deploy/gce/tsconfig.json"] } },
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "error" },
    plugins: { "@nx": nx },
    rules: {
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/no-unsafe-type-assertion": "error",
      "@typescript-eslint/consistent-type-imports": "error",
      ...boundaries()
    }
  },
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
