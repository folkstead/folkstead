// @vitest-environment-options {"url": "http://localhost"}
import { afterEach, describe, expect, it, vi } from "vitest";

async function load(native: boolean) {
  vi.resetModules();
  vi.doMock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => native }, registerPlugin: () => ({ flush: () => Promise.reject(new Error("missing")) }) }));
  vi.doMock("@capacitor/app", () => ({ App: { addListener: vi.fn(), minimizeApp: vi.fn() } }));
  vi.doMock("@capacitor/browser", () => ({ Browser: { open: vi.fn() } }));
  const fetchMock = vi.fn(() => Promise.resolve(Response.json({ ok: true })));
  vi.stubGlobal("fetch", fetchMock);
  const { z } = await import("zod");
  const { api } = await import("./api");
  return { fetchMock, call: () => api("/api/session", z.object({ ok: z.boolean() })), native: await import("./native") };
}

afterEach(() => {
  vi.doUnmock("@capacitor/core");
  vi.unstubAllGlobals();
});

describe("native seam", () => {
  it("keeps API requests relative and credential-free in a browser", async () => {
    const { fetchMock, call } = await load(false);
    await call();
    expect(fetchMock).toHaveBeenCalledWith("/api/session", undefined);
  });

  it("sends absolute credentialed API requests in the native app", async () => {
    const { fetchMock, call } = await load(true);
    await call();
    expect(fetchMock).toHaveBeenCalledWith("https://folkstead.app/api/session", { credentials: "include" });
  });

  it.each([false, true])("routes a terms refusal to the bundled review page (native %s)", async (native) => {
    const { fetchMock, call } = await load(native);
    const replace = vi.fn();
    vi.stubGlobal("location", { pathname: "/communities", replace });
    fetchMock.mockResolvedValueOnce(Response.json({ code: "TERMS_ACCEPTANCE_REQUIRED" }, { status: 403 }));
    await expect(call()).rejects.toMatchObject({ status: 403 });
    expect(replace).toHaveBeenCalledWith("/review-terms?next=%2Fcommunities");
  });

  it("tolerates a missing session plugin", async () => {
    const { native } = await load(true);
    await expect(native.flushSession()).resolves.toBeUndefined();
  });

  it("opens only http and https links externally", async () => {
    const { native } = await load(true);
    await expect(native.openExternal("javascript:alert(1)")).rejects.toThrow("HTTP or HTTPS");
  });
});
