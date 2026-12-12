import { defineConfig } from "vitest/config";

export default defineConfig({
  // Tool specs build real git repositories and spawn Node processes, which can exceed the 5s default on CI runners.
  test: { include: ["tools/**/*.spec.ts"], environment: "node", testTimeout: 30_000 },
});
