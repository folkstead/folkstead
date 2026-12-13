import { describe, expect, it } from "vitest";
import { createLinkStore } from "./link-store";

const KEY = "folkstead.device-calendar.v1";
const link = { communityId: "c1", meetupId: "m1", eventId: "e1", startAt: 1000, url: "https://x/m1", fingerprint: "f1" };

function memory(initial?: string) {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(KEY, initial);
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe("link store", () => {
  it("round trips, replaces on save, and forgets", () => {
    const storage = memory();
    const store = createLinkStore(storage, "a@x.com");
    expect(store.list()).toEqual([]);
    store.save(link);
    expect(store.find("c1", "m1")).toEqual({ ...link, account: "a@x.com" });
    store.save({ ...link, eventId: "e2" });
    expect(store.list()).toHaveLength(1);
    expect(store.find("c1", "m1")?.eventId).toBe("e2");
    store.forget("c1", "m1");
    expect(store.list()).toEqual([]);
    expect(store.find("c1", "m1")).toBeUndefined();
  });

  it("keeps the same Meetup id in two communities separate", () => {
    const store = createLinkStore(memory(), "a@x.com");
    store.save(link);
    store.save({ ...link, communityId: "c2", eventId: "e9" });
    store.forget("c1", "m1");
    expect(store.find("c2", "m1")?.eventId).toBe("e9");
  });

  it("isolates accounts and preserves the other account's links", () => {
    const storage = memory();
    const a = createLinkStore(storage, "a@x.com");
    const b = createLinkStore(storage, "b@x.com");
    a.save(link);
    expect(b.list()).toEqual([]);
    expect(b.find("c1", "m1")).toBeUndefined();
    b.save({ ...link, eventId: "eb" });
    b.forget("c1", "m1");
    b.forget("c1", "other");
    expect(a.find("c1", "m1")?.eventId).toBe("e1");
    a.save({ ...link, meetupId: "m2" });
    expect(b.list()).toEqual([]);
    expect(JSON.parse(storage.data.get(KEY) ?? "[]")).toHaveLength(2);
  });

  it("normalizes the account email", () => {
    const storage = memory();
    createLinkStore(storage, "  A@X.com ").save(link);
    expect(createLinkStore(storage, "a@x.com").list()).toHaveLength(1);
    expect(createLinkStore(storage, "a@x.com").list()[0]?.account).toBe("a@x.com");
  });

  it("reads corrupt or wrong-shaped data as no links", () => {
    expect(createLinkStore(memory("not json"), "a").list()).toEqual([]);
    expect(createLinkStore(memory('{"a":1}'), "a").list()).toEqual([]);
  });

  it("drops invalid entries and keeps valid ones", () => {
    const good = { ...link, account: "a" };
    const withoutStart = { account: good.account, communityId: good.communityId, meetupId: good.meetupId, eventId: good.eventId, url: good.url, fingerprint: good.fingerprint };
    const store = createLinkStore(memory(JSON.stringify([good, withoutStart, { account: "a" }, 5, null])), "a");
    expect(store.list()).toEqual([good]);
  });

  it("reads as no links when getItem throws", () => {
    const store = createLinkStore({ getItem: () => { throw new Error("denied"); }, setItem: () => undefined }, "a");
    expect(store.list()).toEqual([]);
  });

  it("propagates setItem failures", () => {
    const store = createLinkStore({ getItem: () => null, setItem: () => { throw new Error("full"); } }, "a");
    expect(() => store.save(link)).toThrow("full");
  });
});
