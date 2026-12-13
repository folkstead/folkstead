import { describe, expect, it } from "vitest";
import { forgetLastCommunity, launchSlug, rememberLastCommunity, rememberedCommunityId } from "./last-community";

const KEY = "folkstead.last-community.v1";
const communities = [{ id: "c1", slug: "north" }, { id: "c2", slug: "south" }];

function memory(initial?: string) {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(KEY, initial);
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

const throwing = {
  getItem: (): string | null => { throw new Error("blocked"); },
  setItem: (): void => { throw new Error("blocked"); },
  removeItem: (): void => { throw new Error("blocked"); },
};

describe("last community", () => {
  it("remembers nothing at first", () => {
    const storage = memory();
    expect(rememberedCommunityId("a@x.com", storage)).toBeUndefined();
    expect(launchSlug("a@x.com", communities, storage)).toBeUndefined();
  });

  it("opens the remembered community of the same account, ignoring email case and spacing", () => {
    const storage = memory();
    rememberLastCommunity("  A@X.com ", "c2", storage);
    expect(JSON.parse(storage.data.get(KEY) ?? "null")).toEqual({ account: "a@x.com", communityId: "c2" });
    expect(rememberedCommunityId("a@X.COM", storage)).toBe("c2");
    expect(launchSlug("a@x.com", communities, storage)).toBe("south");
  });

  it("never applies another account's record and removes it", () => {
    const storage = memory();
    rememberLastCommunity("a@x.com", "c1", storage);
    expect(rememberedCommunityId("b@x.com", storage)).toBeUndefined();
    expect(storage.data.has(KEY)).toBe(false);
  });

  it("forgets a community that is no longer among the active ones", () => {
    const storage = memory();
    rememberLastCommunity("a@x.com", "gone", storage);
    expect(launchSlug("a@x.com", communities, storage)).toBeUndefined();
    expect(storage.data.has(KEY)).toBe(false);
  });

  it("treats an unreadable value as nothing remembered", () => {
    for (const junk of ["not json", "[]", "{\"account\":1}", "{\"account\":\"a@x.com\"}"]) {
      const storage = memory(junk);
      expect(rememberedCommunityId("a@x.com", storage)).toBeUndefined();
      expect(storage.data.has(KEY)).toBe(false);
    }
  });

  it("never throws when storage is unavailable", () => {
    expect(() => rememberLastCommunity("a@x.com", "c1", throwing)).not.toThrow();
    expect(rememberedCommunityId("a@x.com", throwing)).toBeUndefined();
    expect(launchSlug("a@x.com", communities, throwing)).toBeUndefined();
    expect(() => forgetLastCommunity(throwing)).not.toThrow();
  });

  it("forgets on request", () => {
    const storage = memory();
    rememberLastCommunity("a@x.com", "c1", storage);
    forgetLastCommunity(storage);
    expect(storage.data.has(KEY)).toBe(false);
  });
});
