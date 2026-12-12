import { defineConfig } from "vitest/config";

export default defineConfig({
  // Unit specs for the suite runner sit beside it; the browser journeys in src run under Playwright.
  test: { include: ["apps/web-e2e/*.spec.ts"], environment: "node" },
});
