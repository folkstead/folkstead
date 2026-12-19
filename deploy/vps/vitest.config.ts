import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["deploy/vps/**/*.spec.ts"], environment: "node" },
});
