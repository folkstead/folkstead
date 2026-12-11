import { expect, it, vi } from "vitest";
import { demoProbe } from "./hosted-demo";

it("reports the hosted demo only when the API serves it and remembers definite answers", async () => {
  const enabled = vi.fn(() => Promise.resolve(Response.json({ seeded: false })));
  const probeEnabled = demoProbe(enabled);
  await expect(probeEnabled()).resolves.toBe(true);
  await expect(probeEnabled()).resolves.toBe(true);
  expect(enabled).toHaveBeenCalledTimes(1);

  const ordinary = vi.fn(() => Promise.resolve(Response.json({ code: "NOT_FOUND" }, { status: 404 })));
  const probeOrdinary = demoProbe(ordinary);
  await expect(probeOrdinary()).resolves.toBe(false);
  await expect(probeOrdinary()).resolves.toBe(false);
  expect(ordinary).toHaveBeenCalledTimes(1);
});

it("hides the demo during outages and asks again later", async () => {
  const request = vi.fn<() => Promise<Response>>()
    .mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValueOnce(Response.json({ code: "UNAVAILABLE" }, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ seeded: true }));
  const probe = demoProbe(request);
  await expect(probe()).resolves.toBe(false);
  await expect(probe()).resolves.toBe(false);
  await expect(probe()).resolves.toBe(true);
  expect(request).toHaveBeenCalledTimes(3);
});
