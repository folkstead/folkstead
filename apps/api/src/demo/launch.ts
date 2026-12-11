import { spawn } from "node:child_process";
import { availablePort, preferredDemoPorts } from "./ports.js";
import { resolve } from "node:path";
import { checkoutDirectory } from "./storage.js";

if (process.env.NODE_ENV === "production" || process.env.FOLKSTEAD_DATA_DIR !== undefined) {
  throw new Error("Demo mode requires development with FOLKSTEAD_DATA_DIR unset");
}
const preferred = preferredDemoPorts(checkoutDirectory);
const webPort = await availablePort(preferred.web);
let apiPort = await availablePort(preferred.api);
while (apiPort === webPort) apiPort = await availablePort(0);
const env = {
  ...process.env,
  NODE_ENV: "development",
  FOLKSTEAD_DEMO: "1",
  TSX_TSCONFIG_PATH: resolve(checkoutDirectory, "apps/api/tsconfig.json"),
  FOLKSTEAD_API_PORT: String(apiPort),
  FOLKSTEAD_WEB_PORT: String(webPort),
  FOLKSTEAD_ORIGIN: "http://127.0.0.1:" + webPort,
};
const children = [
  spawn(process.execPath, ["--import", "tsx", "apps/api/src/main.ts"], { cwd: checkoutDirectory, env, stdio: "inherit", windowsHide: true }),
  spawn(process.execPath, [resolve(checkoutDirectory, "node_modules/vite/bin/vite.js"), "--config", "apps/web/vite.config.ts"], { cwd: checkoutDirectory, env, stdio: "inherit", windowsHide: true }),
];
let stopping = false;
function stop(code: number) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill("SIGTERM");
}
for (const child of children) {
  child.once("error", () => stop(1));
  child.once("exit", (code) => stop(code ?? 1));
}
process.once("SIGINT", () => stop(0));
process.once("SIGTERM", () => stop(0));
console.log("Demo preview: " + env.FOLKSTEAD_ORIGIN + "/dev/demo");
console.log("Sandbox: this checkout's .folkstead-demo. Stop with Ctrl+C; restart to reload API changes.");
