import { describe, expect, it } from "vitest";
import type { CalendarAccess, DeviceCalendar, DeviceCalendarEvent } from "./device-calendar";
import { createLinkStore } from "./link-store";
import { calendarEvent, calendarFingerprint } from "./sync-plan";
import type { MeetupSnapshot } from "./sync-plan";
import { createCalendarSync } from "./sync-runner";

const now = Date.parse("2040-01-01T00:00:00.000Z");
const future = "2040-01-15T20:00:00.000Z";
const url = "https://x/m1";
const meetup = { id: "m1", title: "Garden", startAt: future, durationMinutes: 60 };
const snap = (over: Partial<Extract<MeetupSnapshot, { state: "current" }>> = {}, id = "m1"): MeetupSnapshot => ({
  communityId: "c1", meetupId: id, state: "current", title: "Garden", startAt: future, durationMinutes: 60, status: "confirmed", ...over,
});

function fakeCalendar(access: CalendarAccess = "granted") {
  const events = new Map<string, DeviceCalendarEvent>();
  const calls: string[] = [];
  const fail = { exists: new Set<string>(), update: new Set<string>() };
  let next = 0;
  const calendar: DeviceCalendar = {
    access: () => { calls.push("access"); return Promise.resolve(access); },
    requestAccess: () => { calls.push("requestAccess"); return Promise.resolve(access); },
    create: (event) => { calls.push("create"); const id = `e${++next}`; events.set(id, event); return Promise.resolve(id); },
    update: (id, event) => {
      calls.push("update");
      if (fail.update.has(id)) return Promise.reject(new Error("update failed"));
      events.set(id, event);
      return Promise.resolve();
    },
    remove: (id) => { calls.push("remove"); events.delete(id); return Promise.resolve(); },
    exists: (id) => {
      calls.push("exists");
      return fail.exists.has(id) ? Promise.reject(new Error("boom")) : Promise.resolve(events.has(id));
    },
  };
  return { calendar, events, calls, fail };
}

function setup(options: { access?: CalendarAccess; load?: (community: string, id: string) => Promise<MeetupSnapshot | "signed-out" | undefined>; failSave?: boolean; skipped?: () => Promise<ReadonlySet<string> | undefined> } = {}) {
  const fake = fakeCalendar(options.access);
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (options.failSave) throw new Error("full");
      data.set(key, value);
    },
  };
  const store = createLinkStore(storage, "a@x.com");
  const loads: string[] = [];
  const asked = { count: 0 };
  const sync = createCalendarSync({
    calendar: fake.calendar, store, now: () => now,
    skippedCommunities: () => { asked.count++; return options.skipped ? options.skipped() : Promise.resolve(new Set()); },
    loadMeetup: (community, id) => { loads.push(id); return options.load ? options.load(community, id) : Promise.resolve(undefined); },
  });
  return { ...fake, store, sync, loads, data, asked };
}

async function track(s: ReturnType<typeof setup>, id = "m1") {
  await s.sync.add("c1", { ...meetup, id }, `https://x/${id}`);
}

describe("add", () => {
  it("creates the event and remembers it", async () => {
    const s = setup();
    await track(s);
    expect(s.events.size).toBe(1);
    const link = s.store.find("c1", "m1");
    expect(link?.eventId).toBe("e1");
    expect(link?.fingerprint).toBe(calendarFingerprint(calendarEvent(meetup, url)));
    expect(s.events.get("e1")).toEqual(calendarEvent(meetup, url));
    expect(link?.startAt).toBe(Date.parse(future));
  });
  it("makes one event when added twice or concurrently", async () => {
    const s = setup();
    await track(s);
    await track(s);
    expect(s.events.size).toBe(1);
    const t = setup();
    await Promise.all([track(t), track(t), track(t)]);
    expect(t.events.size).toBe(1);
  });
  it("creates a new event when the old one was deleted on the device", async () => {
    const s = setup();
    await track(s);
    s.events.clear();
    await track(s);
    expect(s.events.size).toBe(1);
    expect(s.store.find("c1", "m1")?.eventId).toBe("e2");
    expect(s.store.list()).toHaveLength(1);
  });
  it("removes the created event and rejects when remembering fails", async () => {
    const s = setup({ failSave: true });
    await expect(track(s)).rejects.toThrow("full");
    expect(s.events.size).toBe(0);
  });
});

describe("syncAll", () => {
  it("does nothing without links", async () => {
    const s = setup();
    await s.sync.syncAll();
    expect(s.calls).toEqual([]);
    expect(s.loads).toEqual([]);
  });
  it("updates, removes, and forgets per the plan", async () => {
    const snapshots: Record<string, MeetupSnapshot> = {
      m1: snap({ title: "Renamed" }),
      m2: { communityId: "c1", meetupId: "m2", state: "gone" },
      m3: snap({ startAt: "2030-01-01T00:00:00.000Z" }, "m3"),
      m4: snap({}, "m4"),
    };
    const s = setup({ load: (_c, id) => Promise.resolve(snapshots[id]) });
    for (const id of ["m1", "m2", "m3", "m4"]) await track(s, id);
    await s.sync.syncAll();
    expect(s.events.get("e1")?.title).toBe("Renamed");
    expect(s.store.find("c1", "m1")?.startAt).toBe(Date.parse(future));
    expect(s.store.find("c1", "m1")?.fingerprint).toBe(calendarFingerprint(calendarEvent({ ...meetup, title: "Renamed" }, "https://x/m1")));
    expect(s.events.has("e2")).toBe(false);
    expect(s.store.find("c1", "m2")).toBeUndefined();
    expect(s.events.has("e3")).toBe(true);
    expect(s.store.find("c1", "m3")).toBeUndefined();
    expect(s.store.find("c1", "m4")).toBeDefined();
  });
  it("forgets a link whose event was deleted and never recreates it", async () => {
    const s = setup({ load: () => Promise.resolve(snap({ title: "Renamed" })) });
    await track(s);
    s.events.clear();
    await s.sync.syncAll();
    expect(s.store.list()).toEqual([]);
    expect(s.events.size).toBe(0);
  });
  it("keeps links and never asks when access is not granted", async () => {
    const s = setup({ access: "denied", load: () => Promise.resolve({ communityId: "c1", meetupId: "m1", state: "gone" }) });
    s.store.save({ communityId: "c1", meetupId: "m1", eventId: "e9", startAt: Date.parse(future), url, fingerprint: "f" });
    await s.sync.syncAll();
    expect(s.store.list()).toHaveLength(1);
    expect(s.calls).toEqual(["access"]);
  });
  it("applies nothing when signed out", async () => {
    const s = setup({ load: (_c, id) => Promise.resolve(id === "m2" ? "signed-out" : { communityId: "c1", meetupId: id, state: "gone" }) });
    await track(s, "m1");
    await track(s, "m2");
    await s.sync.syncAll();
    expect(s.store.list()).toHaveLength(2);
    expect(s.events.size).toBe(2);
  });
  it("leaves unknown links for retry while others proceed", async () => {
    const s = setup({
      load: (_c, id) => {
        if (id === "m1") return Promise.reject(new Error("offline"));
        if (id === "m2") return Promise.resolve(undefined);
        return Promise.resolve({ communityId: "c1", meetupId: id, state: "gone" });
      },
    });
    for (const id of ["m1", "m2", "m3"]) await track(s, id);
    await s.sync.syncAll();
    expect(s.store.list().map((link) => link.meetupId)).toEqual(["m1", "m2"]);
  });
  it("skips a link whose exists check fails", async () => {
    const s = setup({ load: (_c, id) => Promise.resolve({ communityId: "c1", meetupId: id, state: "gone" }) });
    await track(s, "m1");
    await track(s, "m2");
    s.fail.exists.add("e1");
    await s.sync.syncAll();
    expect(s.store.list().map((link) => link.meetupId)).toEqual(["m1"]);
  });
  describe("communities with Meetups off", () => {
    const gone = (community: string, id: string): Promise<MeetupSnapshot> => Promise.resolve({ communityId: community, meetupId: id, state: "gone" });

    async function trackIn(s: ReturnType<typeof setup>, community: string, id: string) {
      await s.sync.add(community, { ...meetup, id }, `https://x/${id}`);
    }

    it("leaves a skipped community's links and events alone, with no request, while others sync as before", async () => {
      const s = setup({ skipped: () => Promise.resolve(new Set(["off"])), load: gone });
      await trackIn(s, "off", "m1");
      await trackIn(s, "on", "m2");
      await s.sync.syncAll();
      expect(s.loads).toEqual(["m2"]);
      expect(s.store.find("off", "m1")).toBeDefined();
      expect(s.events.has("e1")).toBe(true);
      expect(s.store.find("on", "m2")).toBeUndefined();
      expect(s.events.has("e2")).toBe(false);
    });
    it("asks once per run, and only when there are links and access", async () => {
      const none = setup();
      await none.sync.syncAll();
      expect(none.asked.count).toBe(0);
      const denied = setup({ access: "denied" });
      await track(denied);
      await denied.sync.syncAll();
      expect(denied.asked.count).toBe(0);
      const s = setup({ load: gone });
      await track(s, "m1");
      await track(s, "m2");
      await s.sync.syncAll();
      expect(s.asked.count).toBe(1);
    });
    it("does nothing for any link when the communities cannot be known", async () => {
      const s = setup({ skipped: () => Promise.resolve(undefined), load: gone });
      await track(s, "m1");
      await s.sync.syncAll();
      expect(s.loads).toEqual([]);
      expect(s.store.find("c1", "m1")).toBeDefined();
      expect(s.events.has("e1")).toBe(true);
    });
    it("does nothing when asking fails", async () => {
      const s = setup({ skipped: () => Promise.reject(new Error("offline")), load: gone });
      await track(s, "m1");
      await expect(s.sync.syncAll()).resolves.toBeUndefined();
      expect(s.loads).toEqual([]);
      expect(s.store.find("c1", "m1")).toBeDefined();
    });
  });
  it("keeps the old fingerprint when an update fails, and retries", async () => {
    const s = setup({ load: (_c, id) => Promise.resolve(snap({ title: `New ${id}` }, id)) });
    await track(s, "m1");
    await track(s, "m2");
    const before = s.store.find("c1", "m1")?.fingerprint;
    s.fail.update.add("e1");
    await expect(s.sync.syncAll()).resolves.toBeUndefined();
    expect(s.store.find("c1", "m1")?.fingerprint).toBe(before);
    expect(s.events.get("e2")?.title).toBe("New m2");
    s.fail.update.clear();
    await s.sync.syncAll();
    expect(s.events.get("e1")?.title).toBe("New m1");
  });
});

describe("started Meetups and reschedules", () => {
  it("stores the new start on update", async () => {
    const later = "2040-01-16T20:00:00.000Z";
    const s = setup();
    await track(s);
    await s.sync.syncMeetup(snap({ startAt: later }));
    expect(s.store.find("c1", "m1")?.startAt).toBe(Date.parse(later));
  });
  it("keeps the event of a started Meetup that is later gone", async () => {
    const s = setup();
    s.store.save({ communityId: "c1", meetupId: "m1", eventId: "e9", startAt: now - 1, url, fingerprint: "f" });
    s.events.set("e9", calendarEvent(meetup, url));
    await s.sync.syncMeetup({ communityId: "c1", meetupId: "m1", state: "gone" });
    expect(s.events.has("e9")).toBe(true);
    expect(s.store.list()).toEqual([]);
  });
});

describe("syncMeetup", () => {
  it("updates from the snapshot without loading", async () => {
    const s = setup();
    await track(s);
    await s.sync.syncMeetup(snap({ title: "Renamed" }));
    expect(s.events.get("e1")?.title).toBe("Renamed");
    expect(s.loads).toEqual([]);
  });
  it("ignores untracked Meetups", async () => {
    const s = setup();
    await s.sync.syncMeetup(snap());
    expect(s.calls).toEqual([]);
  });
  it("removes when the snapshot is gone, leaving other links alone", async () => {
    const s = setup();
    await track(s, "m1");
    await track(s, "m2");
    await s.sync.syncMeetup({ communityId: "c1", meetupId: "m1", state: "gone" });
    expect(s.events.has("e1")).toBe(false);
    expect(s.store.list().map((link) => link.meetupId)).toEqual(["m2"]);
  });
  it("does nothing when access is not granted", async () => {
    const s = setup({ access: "prompt" });
    s.store.save({ communityId: "c1", meetupId: "m1", eventId: "e9", startAt: Date.parse(future), url, fingerprint: "f" });
    await s.sync.syncMeetup({ communityId: "c1", meetupId: "m1", state: "gone" });
    expect(s.store.list()).toHaveLength(1);
  });
});
