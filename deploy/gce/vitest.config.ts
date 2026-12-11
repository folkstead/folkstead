import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["deploy/gce/**/*.spec.ts"], environment: "node" },
});
