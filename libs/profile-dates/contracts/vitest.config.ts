import { defaultServerConditions } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Workspace libraries resolve to their TypeScript source through the `folkstead-source` condition in package.json `imports`.
  ssr: { resolve: { conditions: ["folkstead-source", ...defaultServerConditions] } },
  test: { include: ["libs/profile-dates/contracts/src/**/*.spec.ts"], environment: "node" },
});
