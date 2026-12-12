import tseslint from "typescript-eslint";

/** Text that starts with a working-on-it word and ends with an ellipsis. */
const loadingText = String.raw`=/^\s*(Loading|Checking|Searching|Opening|Sending)\b[^]*(…|\.\.\.)\s*$/`;

export default tseslint.config(
  { ignores: ["dist/**", ".nx/**", "playwright-report/**", "test-results/**", "apps/native/android/**"] },
  {
    files: ["**/*.ts", "**/*.tsx"],
    extends: tseslint.configs.recommendedTypeChecked,
    languageOptions: { parserOptions: { project: ["./libs/*/tsconfig.json", "./apps/*/tsconfig.json", "./tools/tsconfig.json", "./deploy/gce/tsconfig.json"] } },
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "error" },
    rules: {
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/no-unsafe-type-assertion": "error",
      "@typescript-eslint/consistent-type-imports": "error"
    }
  },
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
