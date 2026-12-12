import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/**", ".nx/**", "playwright-report/**", "test-results/**", "apps/native/android/**"] },
  {
    files: ["**/*.ts", "**/*.tsx"],
    extends: tseslint.configs.recommendedTypeChecked,
    languageOptions: { parserOptions: { project: ["./apps/*/tsconfig.json", "./tools/tsconfig.json", "./deploy/gce/tsconfig.json"] } },
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "error" },
    rules: {
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/no-unsafe-type-assertion": "error",
      "@typescript-eslint/consistent-type-imports": "error"
    }
  }
);
