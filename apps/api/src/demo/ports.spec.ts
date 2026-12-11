import { once } from "node:events";
import { createServer } from "node:net";
import { expect, it } from "vitest";
import { availablePort, preferredDemoPorts } from "./ports.js";

it("prefers stable checkout ports and falls back when another stack owns them", async () => {
  expect(preferredDemoPorts("C:/work/one")).toEqual(preferredDemoPorts("C:/work/one"));
  expect(preferredDemoPorts("C:/work/one")).not.toEqual(preferredDemoPorts("C:/work/two"));
  expect(preferredDemoPorts("/work/Case")).not.toEqual(preferredDemoPorts("/work/case"));
  const reserved = createServer();
  reserved.listen(0, "127.0.0.1");
  await once(reserved, "listening");
  const address = reserved.address();
  if (!address || typeof address === "string") throw new Error("Missing reserved port");
  try {
    const fallback = await availablePort(address.port);
    expect(fallback).toBeGreaterThan(0);
    expect(fallback).not.toBe(address.port);
  } finally { await new Promise<void>((done) => reserved.close(() => done())); }
  expect(await availablePort(address.port)).toBe(address.port);
});
