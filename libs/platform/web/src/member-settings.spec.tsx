import { describe, expect, it, vi } from "vitest";
import type { Community } from "@folkstead/contracts/community";
import { memberSetting, onDemandMemberSetting } from "./member-settings";
import type { MemberSetting } from "./member-settings";
import { onDemand } from "./on-demand";

const community: Community = {
  id: "635e6d96-edfa-417a-976d-5e7df718e19f", slug: "sunday-table", name: "Sunday Table", purpose: "", guidelines: "", theme: "clay", timeZone: "UTC", hasLogo: false, features: [],
  membership: { displayName: "North", role: "member" },
};

describe("onDemandMemberSetting", () => {
  it("declares the setting without downloading it, then downloads it once its data is loaded", async () => {
    const load = vi.fn<(communityId: string, signal: AbortSignal) => Promise<string>>().mockResolvedValue("saved");
    const real = memberSetting({ id: "available-to-call", feature: "available-to-call", load, Panel: ({ initial }) => <p>{initial}</p> });
    const importer = vi.fn(() => Promise.resolve(real));
    const setting = onDemandMemberSetting({ id: "available-to-call", feature: "available-to-call", part: onDemand<MemberSetting>(importer) });

    expect(setting).toMatchObject({ id: "available-to-call", feature: "available-to-call" });
    expect(importer).not.toHaveBeenCalled();

    const signal = new AbortController().signal;
    const panel = await setting.load(community, signal);
    expect(importer).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith(community.id, signal);
    expect(typeof panel).toBe("function");

    await setting.load(community, signal);
    expect(importer).toHaveBeenCalledTimes(1);
  });

  it("fails the load when the download fails, so the page can offer a retry", async () => {
    const importer = vi.fn<() => Promise<MemberSetting>>().mockRejectedValue(new TypeError("Failed to fetch dynamically imported module: /setting.js"));
    const setting = onDemandMemberSetting({ id: "attendance-privacy", feature: null, part: onDemand(importer) });
    await expect(setting.load(community, new AbortController().signal)).rejects.toThrow(TypeError);
  });
});
