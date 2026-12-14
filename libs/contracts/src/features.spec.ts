import { describe, expect, it } from "vitest";
import {
  effectiveFeatures, featureChoice, featureIds, featureRecords, featureSettingSchema, featureSettingsSchema, hasFeature, parseFeatureSwitches,
  subFeatures, updateFeatureSchema,
} from "./features.js";
import type { FeatureId, FeatureRecordOf } from "./features.js";
import { defaultPlan, featureAvailabilitySchema, featureLock, featureLockReasons, parseFeatureAvailability, planIds, planRecords } from "./features.js";
import { memberBadgeSchema } from "./member-badges.js";

type Id = "a" | "b" | "c" | "d" | "e" | "f" | "g";
const record = (id: Id, parent: Id | null, mode: "on" | "off" = "on"): FeatureRecordOf<Id> => ({
  id, parent, group: "main", default: mode, plans: "all", requires: [], contributes: {}, title: id, summary: "", whenOff: "",
});
const withRecord = (id: Id, parent: Id | null, extra: Partial<FeatureRecordOf<Id>>): FeatureRecordOf<Id> => ({ ...record(id, parent), ...extra });
// a > b > c (three deep), d beside a, e a sub-feature that is off by default.
const tree = [record("a", null), record("b", "a"), record("c", "b"), record("d", null), record("e", "a", "off")];
// Chat and the sub-features that are on by default, with and without Meetups (Attendance Notices requires it).
const chatTree = ["chat", "announcements", "direct-messages", "direct-message-photos", "chat-photos", "join-notices", "attendance-notices"];
const chatWithoutMeetups = chatTree.filter((id) => id !== "attendance-notices");

describe("feature records", () => {
  it("have unique ids that match featureIds", () => {
    expect(new Set(featureRecords.map(({ id }) => id)).size).toBe(featureRecords.length);
    expect(featureRecords.map(({ id }) => id)).toEqual([...featureIds]);
  });

  it("only name parents and requirements that exist, and never form a cycle", () => {
    const ids = new Set<string>(featureRecords.map(({ id }) => id));
    for (const { id, parent, requires } of featureRecords) {
      if (parent !== null) expect(ids.has(parent)).toBe(true);
      for (const required of requires) expect(ids.has(required)).toBe(true);
      const seen = new Set([id]);
      for (let next = parent; next !== null; next = featureRecords.find((other) => other.id === next)?.parent ?? null) {
        expect(seen.has(next)).toBe(false);
        seen.add(next);
      }
    }
  });

  it("never require themselves, an ancestor, or a feature that leads back to them", () => {
    const byId = new Map(featureRecords.map((record) => [record.id, record]));
    const ancestors = (id: FeatureId): FeatureId[] => {
      const parent = byId.get(id)?.parent ?? null;
      return parent === null ? [] : [parent, ...ancestors(parent)];
    };
    // Everything a feature depends on, through parents and requirements.
    const dependsOn = (id: FeatureId, path: readonly FeatureId[]): void => {
      const record = byId.get(id);
      if (record === undefined) return;
      for (const next of [...(record.parent === null ? [] : [record.parent]), ...record.requires]) {
        expect(path).not.toContain(next);
        dependsOn(next, [...path, next]);
      }
    };
    for (const { id, requires } of featureRecords) {
      expect(requires).not.toContain(id);
      for (const required of requires) expect(ancestors(id)).not.toContain(required);
      dependsOn(id, [id]);
    }
  });

  it("only name plans that exist", () => {
    for (const { plans } of featureRecords) if (plans !== "all") for (const plan of plans) expect(planIds).toContain(plan);
    expect(planRecords.map(({ id }) => id)).toEqual([...planIds]);
    expect(planIds).toContain(defaultPlan);
  });
});

describe("badge features", () => {
  it("declare the label a badge shows, and Available to call is an extra that starts off", () => {
    const record = featureRecords.find(({ id }) => id === "available-to-call");
    expect(record).toMatchObject({ parent: null, group: "extra", default: "off", plans: "all", requires: [], contributes: { badge: { label: "Available to call" } } });
    expect(effectiveFeatures({})).not.toContain("available-to-call");
    expect(effectiveFeatures({ "available-to-call": "on" })).toContain("available-to-call");
  });

  it("are exchanged as a feature and a label only", () => {
    expect(memberBadgeSchema.safeParse({ feature: "available-to-call", label: "Available to call" }).success).toBe(true);
    expect(memberBadgeSchema.safeParse({ feature: "available-to-call" }).success).toBe(false);
    expect(memberBadgeSchema.safeParse({ feature: "x", label: "X", extra: 1 }).success).toBe(false);
  });
});

describe("featureChoice", () => {
  it("uses the owner's choice, else the default", () => {
    expect(featureChoice({}, "members-directory")).toBe("on");
    expect(featureChoice({ "members-directory": "off" }, "members-directory")).toBe("off");
    expect(featureChoice({}, "e", tree)).toBe("off");
    expect(featureChoice({ e: "on" }, "e", tree)).toBe("on");
  });
});

describe("effectiveFeatures", () => {
  it("lists on features in record order", () => {
    expect(effectiveFeatures({})).toEqual(["members-directory", "discussions", "discussion-photos", "meetups", "find-a-time", "meetup-feedback", "meetup-photos", "attendee-names", ...chatTree]);
    expect(effectiveFeatures({ "members-directory": "off" })).toEqual(["discussions", "discussion-photos", "meetups", "find-a-time", "meetup-feedback", "meetup-photos", "attendee-names", ...chatTree]);
    expect(effectiveFeatures({}, tree)).toEqual(["a", "b", "c", "d"]);
  });

  it("nests Photos in Discussions under Discussions, both on by default", () => {
    expect(effectiveFeatures({})).toEqual(["members-directory", "discussions", "discussion-photos", "meetups", "find-a-time", "meetup-feedback", "meetup-photos", "attendee-names", ...chatTree]);
    expect(effectiveFeatures({ discussions: "off" })).toEqual(["members-directory", "meetups", "find-a-time", "meetup-feedback", "meetup-photos", "attendee-names", ...chatTree]);
    expect(effectiveFeatures({ "discussion-photos": "off" })).toEqual(["members-directory", "discussions", "meetups", "find-a-time", "meetup-feedback", "meetup-photos", "attendee-names", ...chatTree]);
    expect(subFeatures("discussions").map(({ id }) => id)).toEqual(["discussion-photos"]);
  });

  it("hides everything beneath an off parent, to any depth, and keeps each choice", () => {
    expect(effectiveFeatures({ a: "off" }, tree)).toEqual(["d"]);
    expect(effectiveFeatures({ b: "off" }, tree)).toEqual(["a", "d"]);
    expect(effectiveFeatures({ a: "off", c: "on", b: "on" }, tree)).toEqual(["d"]);
    expect(effectiveFeatures({ a: "on", c: "off" }, tree)).toEqual(["a", "b", "d"]);
    expect(effectiveFeatures({ c: "off" }, tree)).toEqual(["a", "b", "d"]);
    expect(effectiveFeatures({ e: "on" }, tree)).toEqual(["a", "b", "c", "d", "e"]);
    expect(effectiveFeatures({ e: "on", a: "off" }, tree)).toEqual(["d"]);
  });
});

describe("Meetups features", () => {
  it("nest Find a Time, Private Feedback, and Attendee Names under Meetups, all on by default", () => {
    expect(subFeatures("meetups").map(({ id }) => id)).toEqual(["find-a-time", "meetup-feedback", "meetup-photos", "attendee-names"]);
    expect(featureRecords.find(({ id }) => id === "meetups")).toMatchObject({ parent: null, group: "main", default: "on", plans: "all" });
  });

  it("hide the three sub-features when Meetups is off but keep their own choices", () => {
    expect(effectiveFeatures({ meetups: "off" })).toEqual(["members-directory", "discussions", "discussion-photos", ...chatWithoutMeetups]);
    expect(effectiveFeatures({ meetups: "off", "find-a-time": "on" })).toEqual(["members-directory", "discussions", "discussion-photos", ...chatWithoutMeetups]);
    expect(effectiveFeatures({ "find-a-time": "off" })).toEqual(["members-directory", "discussions", "discussion-photos", "meetups", "meetup-feedback", "meetup-photos", "attendee-names", ...chatTree]);
  });
});

describe("Chat feature", () => {
  it("is a main area, on by default on every plan", () => {
    expect(featureRecords.find(({ id }) => id === "chat")).toMatchObject({ parent: null, group: "main", default: "on", plans: "all", requires: [] });
    expect(effectiveFeatures({ chat: "off" })).not.toContain("chat");
  });

  it("nests its sub-features under it, with Photos in Direct Messages three levels deep", () => {
    expect(subFeatures("chat").map(({ id }) => id)).toEqual(["announcements", "direct-messages", "chat-photos", "join-notices", "attendance-notices", "celebrations", "daily-tip", "daily-roundup"]);
    expect(subFeatures("direct-messages").map(({ id }) => id)).toEqual(["direct-message-photos"]);
    for (const record of featureRecords.filter(({ parent }) => parent === "chat" || parent === "direct-messages")) {
      expect(record).toMatchObject({ group: "main", plans: "all", contributes: {} });
    }
  });

  it.each(["celebrations", "daily-tip", "daily-roundup"] as const)("starts %s off with an owner opt-in", (feature) => {
    expect(featureChoice({}, feature)).toBe("off");
    expect(effectiveFeatures({})).not.toContain(feature);
    expect(effectiveFeatures({ [feature]: "on" })).toContain(feature);
    expect(effectiveFeatures({ chat: "off", [feature]: "on" })).not.toContain(feature);
  });

  it("hides every sub-feature while Chat is off, and keeps each choice", () => {
    expect(effectiveFeatures({ chat: "off", celebrations: "on", "direct-messages": "on" })).toEqual(["members-directory", "discussions", "discussion-photos", "meetups", "find-a-time", "meetup-feedback", "meetup-photos", "attendee-names"]);
    expect(effectiveFeatures({ "direct-messages": "off" })).not.toContain("direct-message-photos");
    expect(effectiveFeatures({ "direct-messages": "off", "direct-message-photos": "on" })).not.toContain("direct-message-photos");
  });

  it("needs Meetups for Attendance Notices", () => {
    expect(featureRecords.find(({ id }) => id === "attendance-notices")).toMatchObject({ parent: "chat", requires: ["meetups"] });
    expect(effectiveFeatures({ meetups: "off" })).not.toContain("attendance-notices");
    expect(effectiveFeatures({ meetups: "off", "attendance-notices": "on" })).not.toContain("attendance-notices");
    expect(effectiveFeatures({}, featureRecords, { plan: "standard", availability: { meetups: "unavailable" } })).not.toContain("attendance-notices");
  });
});

describe("requires", () => {
  // f needs d; g is under a and needs f, so it needs a, f, and d.
  const needs = [...tree, withRecord("f", null, { requires: ["d"] }), withRecord("g", "a", { requires: ["f"] })];

  it("leaves a feature out while one it requires is off, and keeps its choice", () => {
    expect(effectiveFeatures({}, needs)).toEqual(["a", "b", "c", "d", "f", "g"]);
    expect(effectiveFeatures({ d: "off" }, needs)).toEqual(["a", "b", "c"]);
    expect(effectiveFeatures({ d: "off", f: "on", g: "on" }, needs)).toEqual(["a", "b", "c"]);
    expect(effectiveFeatures({ f: "off" }, needs)).toEqual(["a", "b", "c", "d"]);
    expect(effectiveFeatures({ a: "off" }, needs)).toEqual(["d", "f"]);
  });

  it("brings it back when the required feature is on again", () => {
    const switches: Partial<Record<Id, "on" | "off">> = { d: "off", g: "on" };
    expect(effectiveFeatures(switches, needs)).not.toContain("g");
    switches.d = "on";
    expect(effectiveFeatures(switches, needs)).toContain("g");
  });

  it("leaves it out while a required feature is locked", () => {
    expect(effectiveFeatures({}, needs, { plan: "standard", availability: { d: "unavailable" } })).toEqual(["a", "b", "c"]);
    expect(effectiveFeatures({}, needs, { plan: "standard", availability: { f: "unavailable" } })).toEqual(["a", "b", "c", "d"]);
  });

  it("never recurses forever on a cycle", () => {
    const loop = [withRecord("a", null, { requires: ["b"] }), withRecord("b", null, { requires: ["a"] }), record("c", null)];
    expect(effectiveFeatures({}, loop)).toEqual(["c"]);
    expect(effectiveFeatures({}, [withRecord("a", "a", {})])).toEqual([]);
  });
});

describe("subFeatures", () => {
  it("lists direct children in record order", () => {
    expect(subFeatures("a", tree).map(({ id }) => id)).toEqual(["b", "e"]);
    expect(subFeatures("c", tree)).toEqual([]);
    expect(subFeatures("members-directory")).toEqual([]);
  });
});

describe("hasFeature", () => {
  it("checks the community's effective list", () => {
    expect(hasFeature({ features: ["members-directory", "future"] }, "members-directory")).toBe(true);
    expect(hasFeature({ features: ["future"] }, "members-directory")).toBe(false);
  });
});

describe("parseFeatureSwitches", () => {
  it("keeps known ids with valid modes", () => {
    expect(parseFeatureSwitches({ "members-directory": "off" })).toEqual({ "members-directory": "off" });
  });

  it("drops unknown keys and invalid values", () => {
    expect(parseFeatureSwitches({ retired: "off", "members-directory": "maybe" })).toEqual({});
    expect(parseFeatureSwitches({ "members-directory": 1 })).toEqual({});
  });

  it.each([null, undefined, "x", 3, true, [], ["members-directory"], "{}"])("gives nothing for %j", (stored) => {
    expect(parseFeatureSwitches(stored)).toEqual({});
  });

  it("ignores inherited keys", () => {
    expect(parseFeatureSwitches(Object.create({ "members-directory": "off" }))).toEqual({});
  });
});

describe("schemas", () => {
  it("accepts a setting, a list, and an update, and rejects extras and bad modes", () => {
    expect(featureSettingSchema.safeParse({ id: "members-directory", mode: "on" }).success).toBe(true);
    expect(featureSettingSchema.safeParse({ id: "members-directory", mode: "maybe" }).success).toBe(false);
    expect(featureSettingSchema.safeParse({ id: "x", mode: "on", extra: 1 }).success).toBe(false);
    expect(featureSettingsSchema.safeParse({ features: [{ id: "members-directory", mode: "off" }] }).success).toBe(true);
    expect(featureSettingsSchema.safeParse({ features: [], extra: 1 }).success).toBe(false);
    expect(updateFeatureSchema.safeParse({ mode: "off", expectedMode: "on" }).success).toBe(true);
    expect(updateFeatureSchema.safeParse({ mode: "off" }).success).toBe(false);
    expect(updateFeatureSchema.safeParse({ mode: "off", expectedMode: "on", extra: 1 }).success).toBe(false);
  });
});

const gated = [
  withRecord("a", null, { released: false }),
  withRecord("b", "a", {}),
  withRecord("c", null, { plans: ["plus"] }),
  withRecord("d", null, {}),
];
const standard = { plan: "standard", availability: {} };

describe("featureLock", () => {
  it("is open for a released feature on a plan that includes it", () => {
    expect(featureLock("d", standard, gated)).toBeNull();
    expect(featureLock("members-directory", standard)).toBeNull();
  });

  it("holds back an unreleased feature as release, and one outside the plan as plan", () => {
    expect(featureLock("a", standard, gated)).toBe("release");
    expect(featureLock("c", standard, gated)).toBe("plan");
    expect(featureLock("c", { plan: "plus", availability: {} }, gated)).toBeNull();
    expect(featureLock("c", { plan: "standard", availability: { c: "follow" } }, gated)).toBe("plan");
  });

  it("lets staff make a feature available whatever its release or plan", () => {
    expect(featureLock("a", { plan: "standard", availability: { a: "available" } }, gated)).toBeNull();
    expect(featureLock("c", { plan: "standard", availability: { c: "available" } }, gated)).toBeNull();
  });

  it("lets staff make a feature unavailable, as release if unreleased and plan otherwise", () => {
    expect(featureLock("d", { plan: "plus", availability: { d: "unavailable" } }, gated)).toBe("plan");
    expect(featureLock("a", { plan: "plus", availability: { a: "unavailable" } }, gated)).toBe("release");
    expect(featureLock("members-directory", { plan: "standard", availability: { "members-directory": "unavailable" } })).toBe("plan");
  });

  it("treats an unknown feature as not released", () => {
    expect(featureLock<string>("zzz", standard, gated)).toBe("release");
  });

  it("describes each lock", () => {
    expect(featureLockReasons).toEqual({ release: "Coming soon", plan: "Not included in your plan" });
  });
});

describe("effectiveFeatures with access", () => {
  it("holds back an unreleased feature and its children by default", () => {
    expect(effectiveFeatures({}, gated)).toEqual(["d"]);
  });

  it("hides the children of a locked parent but keeps their own choices", () => {
    const open = { plan: "standard", availability: { a: "available" } } as const;
    expect(effectiveFeatures({}, gated, open)).toEqual(["a", "b", "d"]);
    expect(effectiveFeatures({}, tree, { plan: "standard", availability: { a: "unavailable" } })).toEqual(["d"]);
    expect(effectiveFeatures({ b: "off" }, gated, open)).toEqual(["a", "d"]);
  });

  it("applies the plan, and works with the built-in records", () => {
    expect(effectiveFeatures({}, gated, { plan: "plus", availability: { a: "available" } })).toEqual(["a", "b", "c", "d"]);
    expect(effectiveFeatures({}, featureRecords, { plan: "standard", availability: { "members-directory": "unavailable" } })).toEqual(["discussions", "discussion-photos", "meetups", "find-a-time", "meetup-feedback", "meetup-photos", "attendee-names", ...chatTree]);
    expect(effectiveFeatures({}, featureRecords, standard)).toEqual(["members-directory", "discussions", "discussion-photos", "meetups", "find-a-time", "meetup-feedback", "meetup-photos", "attendee-names", ...chatTree]);
  });
});

describe("parseFeatureAvailability", () => {
  it("keeps known ids with available or unavailable", () => {
    expect(parseFeatureAvailability({ "members-directory": "unavailable" })).toEqual({ "members-directory": "unavailable" });
    expect(parseFeatureAvailability({ "members-directory": "available" })).toEqual({ "members-directory": "available" });
  });

  it("drops follow, unknown keys and bad values", () => {
    expect(parseFeatureAvailability({ "members-directory": "follow" })).toEqual({});
    expect(parseFeatureAvailability({ retired: "available", "members-directory": "maybe" })).toEqual({});
    expect(parseFeatureAvailability({ "members-directory": 1 })).toEqual({});
  });

  it.each([null, undefined, "x", 3, true, [], ["members-directory"], "{}"])("gives nothing for %j", (stored) => {
    expect(parseFeatureAvailability(stored)).toEqual({});
  });

  it("ignores inherited keys", () => {
    expect(parseFeatureAvailability(Object.create({ "members-directory": "unavailable" }))).toEqual({});
  });

  it("has a schema for the three values", () => {
    expect(featureAvailabilitySchema.options).toEqual(["follow", "available", "unavailable"]);
  });
});

describe("a locked setting", () => {
  it("is listed with its lock, and the key may be omitted", () => {
    expect(featureSettingSchema.safeParse({ id: "members-directory", mode: "on", locked: "plan" }).success).toBe(true);
    expect(featureSettingSchema.safeParse({ id: "members-directory", mode: "on", locked: "other" }).success).toBe(false);
  });
});
