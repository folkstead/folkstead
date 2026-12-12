import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/**
 * Runs the Capacitor CLI or the Gradle wrapper for one variant from apps/native, with the variant chosen by environment
 * rather than shell syntax so it behaves the same on Windows, macOS, and Linux.
 *
 *   tsx run-capacitor.ts sync debug|release       copies the built web app into the Android project
 *   tsx run-capacitor.ts gradle debug|release ... runs the Gradle wrapper in apps/native/android
 */
const [command, variant, ...rest] = process.argv.slice(2);
if ((command !== "sync" && command !== "gradle") || (variant !== "debug" && variant !== "release")) {
  throw new Error("Usage: run-capacitor.ts sync|gradle debug|release [gradle arguments]");
}

const native = fileURLToPath(new URL(".", import.meta.url));
const env = { ...process.env, FOLKSTEAD_NATIVE_DEBUG: variant === "debug" ? "1" : "0" };
const windows = process.platform === "win32";
const capacitor = fileURLToPath(new URL("../../node_modules/@capacitor/cli/bin/capacitor", import.meta.url));
const android = native + "android";
// Windows runs a batch file only through the command interpreter, which needs the full path.
const gradle = windows ? ["cmd.exe", ["/d", "/c", android + "\\gradlew.bat", ...rest]] as const : [android + "/gradlew", rest] as const;
const result = command === "sync"
  ? spawnSync(process.execPath, [capacitor, "sync", "android"], { cwd: native, env, stdio: "inherit" })
  : spawnSync(gradle[0], gradle[1], { cwd: android, env, stdio: "inherit" });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
