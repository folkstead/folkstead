import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defaultClientConditions } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  // Workspace libraries resolve through tsconfig `paths` and the `folkstead-source` condition in package.json `imports`.
  resolve: { tsconfigPaths: true, conditions: ["folkstead-source", ...defaultClientConditions] },
  plugins: [react()],
  test: { include: ["src/**/*.spec.ts?(x)"], environment: "jsdom", setupFiles: ["src/test-setup.ts"] },
});
