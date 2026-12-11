import { linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { assertOrdinaryStorage, demoStorage, lockDemo } from "./storage.js";
import { readConfig } from "../config.js";

it("owns a separate checkout directory and cookie namespace and releases process ownership", () => {
  const root = mkdtempSync(join(tmpdir(), "folkstead-demo-storage-"));
  const other = mkdtempSync(join(tmpdir(), "folkstead-demo-storage-"));
  try {
    const storage = demoStorage(root);
    expect(storage.directory).toBe(join(root, ".folkstead-demo"));
    expect(storage.cookiePrefix).toBe(demoStorage(root).cookiePrefix);
    expect(storage.cookiePrefix).not.toBe(demoStorage(other).cookiePrefix);
    const release = lockDemo(storage.directory);
    try { expect(() => lockDemo(storage.directory)).toThrow("already running"); }
    finally { release(); }
    lockDemo(storage.directory)();
    const original = join(other, "ordinary.sqlite");
    writeFileSync(original, "ordinary data");
    const database = join(storage.directory, "folkstead.sqlite");
    linkSync(original, database);
    expect(() => demoStorage(root)).toThrow("ordinary directories and files");
    rmSync(database);
    const linked = process.platform === "win32" ? join(storage.directory, "logos") : database;
    symlinkSync(process.platform === "win32" ? other : original, linked, process.platform === "win32" ? "junction" : "file");
    expect(() => demoStorage(root)).toThrow("ordinary directories and files");
    rmSync(linked, { recursive: process.platform === "win32" });
    symlinkSync(join(other, "does-not-exist"), linked, process.platform === "win32" ? "junction" : "file");
    expect(() => demoStorage(root)).toThrow("ordinary directories and files");  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(other, { recursive: true, force: true });
  }
});

it("rejects a production demo without its own directory and local directory overrides before creating storage", () => {
  expect(() => readConfig({ NODE_ENV: "production", FOLKSTEAD_DEMO: "1", FOLKSTEAD_ORIGIN: "https://example.test", BETTER_AUTH_SECRET: "0123456789abcdef0123456789abcdef" })).toThrow("explicit FOLKSTEAD_DATA_DIR");
  expect(() => readConfig({ FOLKSTEAD_DEMO: "1", FOLKSTEAD_DATA_DIR: "ordinary-data" })).toThrow("checkout-owned storage");
  expect(() => readConfig({ FOLKSTEAD_DEMO: "1", FOLKSTEAD_ORIGIN: "http://example.test" })).toThrow("loopback");
});


it("refuses populated unmarked storage, mismatched ownership, and ordinary access to a demo sandbox", () => {
  const root = mkdtempSync(join(tmpdir(), "folkstead-demo-owner-"));
  try {
    const directory = join(root, ".folkstead-demo");
    mkdirSync(directory);
    const ordinary = join(directory, "folkstead.sqlite");
    writeFileSync(ordinary, "ordinary database must survive");
    expect(() => demoStorage(root)).toThrow("populated unmarked");
    rmSync(ordinary);
    const storage = demoStorage(root);
    expect(() => assertOrdinaryStorage(storage.directory)).toThrow("ordinary stack");
    expect(() => readConfig({ FOLKSTEAD_DATA_DIR: storage.directory })).toThrow("ordinary stack");
    writeFileSync(join(directory, ".demo-owner"), "a different owner");
    expect(() => demoStorage(root)).toThrow("ownership marker");
  } finally { rmSync(root, { recursive: true, force: true }); }
});
