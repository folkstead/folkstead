import { isNotFound } from "@tanstack/react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveAreas } from "@folkstead/contracts/areas";
import { areaPages, onDemand, useOnDemand } from "./on-demand";
import type { OnDemand } from "./on-demand";

const part = { name: "the pages" };
const failed = () => new TypeError("Failed to fetch dynamically imported module: /pages.js");

describe("onDemand", () => {
  it("downloads once, however many callers ask at the same time", async () => {
    const importer = vi.fn(() => Promise.resolve(part));
    const pages = onDemand(importer);
    expect(pages.peek()).toBeUndefined();
    const [first, second] = await Promise.all([pages.load(), pages.load()]);
    expect(first).toBe(part);
    expect(second).toBe(part);
    await pages.load();
    expect(importer).toHaveBeenCalledTimes(1);
    expect(pages.peek()).toBe(part);
    expect(pages.loaded()).toBe(part);
  });

  it("forgets a failed download, so the next call tries again", async () => {
    const importer = vi.fn<() => Promise<typeof part>>().mockRejectedValueOnce(failed()).mockResolvedValueOnce(part);
    const pages = onDemand(importer);
    await expect(pages.load()).rejects.toThrow(TypeError);
    expect(pages.peek()).toBeUndefined();
    await expect(pages.load()).resolves.toBe(part);
    expect(importer).toHaveBeenCalledTimes(2);
  });

  it("refuses to hand out a part that has not arrived", () => {
    expect(() => onDemand(() => Promise.resolve(part)).loaded()).toThrow();
  });
});

describe("areaPages", () => {
  // A test list in which Meetups is switched by a feature, so a community can have it off.
  const areas = resolveAreas(
    [{ id: "home", feature: null, contributes: { tab: { label: "Home", path: "home" } } }, { id: "meetups", feature: "meetups" }],
    [{ id: "meetups", contributes: { tab: { label: "Meetups", path: "meetups" } } }],
  );

  it("answers like a missing page, and downloads nothing, when the area is off", async () => {
    const importer = vi.fn(() => Promise.resolve(part));
    const error: unknown = await areaPages({ features: [] }, "meetups", onDemand(importer), areas).catch((reason: unknown) => reason);
    expect(isNotFound(error)).toBe(true);
    expect(importer).not.toHaveBeenCalled();
  });

  it("downloads the pages when the area is on", async () => {
    const importer = vi.fn(() => Promise.resolve(part));
    await expect(areaPages({ features: ["meetups"] }, "meetups", onDemand(importer), areas)).resolves.toBe(part);
    expect(importer).toHaveBeenCalledTimes(1);
  });
});

describe("useOnDemand", () => {
  const container = document.createElement("div");
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  function Show({ pages, retryKey }: { pages: OnDemand<typeof part> | undefined; retryKey?: number }) {
    return <p>{useOnDemand(pages, retryKey)?.name ?? "nothing"}</p>;
  }

  async function show(pages: OnDemand<typeof part> | undefined, retryKey?: number) {
    await act(async () => {
      root.render(<Show pages={pages} {...(retryKey === undefined ? {} : { retryKey })} />);
      await Promise.resolve();
    });
  }

  it("shows nothing until the part arrives, then the part", async () => {
    const download = Promise.withResolvers<typeof part>();
    await show(onDemand(() => download.promise));
    expect(container.textContent).toBe("nothing");
    await act(async () => {
      download.resolve(part);
      await download.promise;
    });
    expect(container.textContent).toBe("the pages");
  });

  it("downloads nothing while the part is not wanted", async () => {
    await show(undefined);
    expect(container.textContent).toBe("nothing");
  });

  it("stays empty after a failure, and tries again when the retry key changes", async () => {
    const importer = vi.fn<() => Promise<typeof part>>().mockRejectedValueOnce(failed()).mockResolvedValueOnce(part);
    const pages = onDemand(importer);
    await show(pages, 1);
    expect(container.textContent).toBe("nothing");
    await show(pages, 1);
    expect(importer).toHaveBeenCalledTimes(1);
    await show(pages, 2);
    expect(container.textContent).toBe("the pages");
    expect(importer).toHaveBeenCalledTimes(2);
  });
});
