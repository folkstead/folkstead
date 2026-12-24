import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import Sqlite from "better-sqlite3";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const checkoutDirectory = fileURLToPath(new URL("../../../../", import.meta.url));

const markerName = ".demo-owner";
export function assertOrdinaryStorage(directory: string) {
  if (lstatSync(join(directory, markerName), { throwIfNoEntry: false })) {
    throw new Error("Demo sandbox storage cannot be used by an ordinary stack");
  }
}

export function demoStorage(root = checkoutDirectory) {
  return claimDemoStorage(resolve(root, ".folkstead-demo"), resolve(root), "Folkstead local demo sandbox v1");
}

/** The operator-enabled public demo owns its configured data directory outright. */
export function hostedDemoStorage(directory: string) {
  return claimDemoStorage(resolve(directory), resolve(directory), "Folkstead hosted demo v1");
}

function claimDemoStorage(directory: string, owner: string, label: string) {
  let ancestor = dirname(directory);
  while (true) {
    if (lstatSync(ancestor).isSymbolicLink()) throw new Error("Demo storage cannot use linked paths");
    const parent = dirname(ancestor);
    if (parent === ancestor) break;
    ancestor = parent;
  }
  function regular(path: string, kind: "directory" | "file") {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) return;
    if (stat.isSymbolicLink() || stat.nlink > 1 && kind === "file" || (kind === "directory" ? !stat.isDirectory() : !stat.isFile())) {
      throw new Error("Demo storage must use ordinary directories and files");
    }
  }
  regular(directory, "directory");
  mkdirSync(directory, { recursive: true });
  regular(join(directory, "logos"), "directory");
  regular(join(directory, "chat-photos"), "directory");
  regular(join(directory, "profile-photos"), "directory");
  regular(join(directory, "account-photos"), "directory");
  for (const file of ["folkstead.sqlite", "folkstead.sqlite-wal", "folkstead.sqlite-shm", "runtime.lock", "runtime.lock-journal"]) regular(join(directory, file), "file");
  const cookiePrefix = "folkstead-demo-" + createHash("sha256").update(owner).digest("hex").slice(0, 16);
  const marker = join(directory, markerName);
  regular(marker, "file");
  const ownership = label + "\n" + cookiePrefix + "\n";
  if (!lstatSync(marker, { throwIfNoEntry: false })) {
    if (readdirSync(directory).length > 0) throw new Error("Refusing to claim populated unmarked demo storage");
    writeFileSync(marker, ownership, { flag: "wx" });
  }
  if (readFileSync(marker, "utf8") !== ownership) throw new Error("Demo storage ownership marker does not match this checkout");
  return { directory, cookiePrefix };
}

export function lockDemo(directory: string) {
  const lock = new Sqlite(join(directory, "runtime.lock"), { timeout: 0 });
  try {
    // SQLite's operating-system lock is released even if the runtime is killed.
    lock.exec("BEGIN EXCLUSIVE");
    return () => lock.close();
  } catch (error) {
    lock.close();
    throw new Error("This checkout's demo is already running", { cause: error });
  }
}
