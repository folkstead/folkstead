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

/** The module boundary rule, allowing only the given relative imports (regular expressions) into other projects. */
const boundaries = (...allow) => ({
  "@nx/enforce-module-boundaries": ["error", {
    allow,
    depConstraints: Object.entries(layers).map(([layer, reaches]) => ({
      sourceTag: `layer:${layer}`,
      onlyDependOnLibsWithTags: reaches.map((target) => `layer:${target}`)
    }))
  }]
});

/** The API and browser tests run on Node without alias rewriting, so they reach contracts by relative path. */
const contractsByPath = String.raw`^(\.\./)+libs/contracts/src/`;

export default tseslint.config(
  { ignores: ["dist/**", ".nx/**", "playwright-report/**", "test-results/**", "apps/native/android/**"] },
  {
    files: ["**/*.ts", "**/*.tsx"],
    extends: tseslint.configs.recommendedTypeChecked,
    languageOptions: { parserOptions: { project: ["./libs/*/tsconfig.json", "./apps/*/tsconfig.json", "./tools/tsconfig.json", "./deploy/gce/tsconfig.json"] } },
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "error" },
    plugins: { "@nx": nx },
    rules: {
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/no-unsafe-type-assertion": "error",
      "@typescript-eslint/consistent-type-imports": "error",
      ...boundaries()
    }
  },
  { files: ["apps/api/**/*.ts"], rules: boundaries(contractsByPath) },
  // The browser tests also serve the web app through its Vite config.
  { files: ["apps/web-e2e/**/*.ts"], rules: boundaries(contractsByPath, String.raw`^\.\./web/vite\.config\.js$`) },
  // The web build reads the release history kept with the tools; app source does not import tools.
  { files: ["apps/web/vite.config.ts"], rules: boundaries(String.raw`^\.\./\.\./tools/app-version-history\.ts$`) },
  {
    // Loading is shown with a spinner or skeleton, never with words. See docs/ui-style-guide.md, Feedback and States.
    files: ["apps/web/src/**/*.tsx", "libs/ui/src/**/*.tsx"],
    ignores: ["**/*.spec.tsx"],
    rules: {
      "no-restricted-syntax": ["error", ...["JSXText[value", "Literal[value", "TemplateElement[value.raw"].map((node) => ({
        selector: node + loadingText + "]",
        message: "Do not show loading text such as \"Loading…\". Use Spinner, Skeleton, or Button pending, and give it an accessible label (docs/ui-style-guide.md, Feedback and States)."
      })), {
        selector: "JSXOpeningElement[name.name=\"p\"] > JSXAttribute[name.name=\"className\"] > Literal[value=/^error( |$)/]",
        message: "Use InlineError from @folkstead/ui/controls for inline errors (docs/ui-style-guide.md, Feedback and States)."
      }]
    }
  },
  {
    // The web app reaches shared libraries through their aliases, not by relative path.
    files: ["apps/web/**/*.ts", "apps/web/**/*.tsx"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{
        regex: "^(\\.\\./)+libs/",
        message: "Import shared code through @folkstead/ui/* or @folkstead/contracts/*, not a relative path into libs."
      }] }]
    }
  },
  {
    // Libraries stay independent of the apps that use them.
    files: ["libs/**/*.ts", "libs/**/*.tsx"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{
        regex: "^(\\.\\./)+apps/",
        message: "Libraries must not import from apps."
      }] }]
    }
  }
);
