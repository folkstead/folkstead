import { describe, expect, it } from "vitest";
import {
  effectiveFeatures, featureChoice, featureIds, featureRecords, featureSettingSchema, featureSettingsSchema, hasFeature, parseFeatureSwitches,
  subFeatures, updateFeatureSchema,
} from "./features.js";
import type { FeatureRecordOf } from "./features.js";
import { defaultPlan, featureAvailabilitySchema, featureLock, featureLockReasons, parseFeatureAvailability, planIds, planRecords } from "./features.js";
import { memberBadgeSchema } from "./member-badges.js";

type Id = "a" | "b" | "c" | "d" | "e";
const record = (id: Id, parent: Id | null, mode: "on" | "off" = "on"): FeatureRecordOf<Id> => ({
  id, parent, group: "main", default: mode, plans: "all", requires: [], contributes: {}, title: id, summary: "", whenOff: "",
});
// a > b > c (three deep), d beside a, e a sub-feature that is off by default.
const tree = [record("a", null), record("b", "a"), record("c", "b"), record("d", null), record("e", "a", "off")];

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
    expect(effectiveFeatures({})).toEqual(["members-directory", "discussions", "discussion-photos", "meetups", "find-a-time", "meetup-feedback", "attendee-names", "chat"]);
    expect(effectiveFeatures({ "members-directory": "off" })).toEqual(["discussions", "discussion-photos", "meetups", "find-a-time", "meetup-feedback", "attendee-names", "chat"]);
    expect(effectiveFeatures({}, tree)).toEqual(["a", "b", "c", "d"]);
  });

  it("nests Photos in Discussions under Discussions, both on by default", () => {
    expect(effectiveFeatures({})).toEqual(["members-directory", "discussions", "discussion-photos", "meetups", "find-a-time", "meetup-feedback", "attendee-names", "chat"]);
    expect(effectiveFeatures({ discussions: "off" })).toEqual(["members-directory", "meetups", "find-a-time", "meetup-feedback", "attendee-names", "chat"]);
    expect(effectiveFeatures({ "discussion-photos": "off" })).toEqual(["members-directory", "discussions", "meetups", "find-a-time", "meetup-feedback", "attendee-names", "chat"]);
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
    expect(subFeatures("meetups").map(({ id }) => id)).toEqual(["find-a-time", "meetup-feedback", "attendee-names"]);
    expect(featureRecords.find(({ id }) => id === "meetups")).toMatchObject({ parent: null, group: "main", default: "on", plans: "all" });
  });

  it("hide the three sub-features when Meetups is off but keep their own choices", () => {
    expect(effectiveFeatures({ meetups: "off" })).toEqual(["members-directory", "discussions", "discussion-photos", "chat"]);
    expect(effectiveFeatures({ meetups: "off", "find-a-time": "on" })).toEqual(["members-directory", "discussions", "discussion-photos", "chat"]);
    expect(effectiveFeatures({ "find-a-time": "off" })).toEqual(["members-directory", "discussions", "discussion-photos", "meetups", "meetup-feedback", "attendee-names", "chat"]);
  });
});

describe("Chat feature", () => {
  it("is a main area, on by default on every plan, with no sub-features yet", () => {
    expect(featureRecords.find(({ id }) => id === "chat")).toMatchObject({ parent: null, group: "main", default: "on", plans: "all", requires: [] });
    expect(subFeatures("chat")).toEqual([]);
    expect(effectiveFeatures({ chat: "off" })).not.toContain("chat");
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

const withRecord = (id: Id, parent: Id | null, extra: Partial<FeatureRecordOf<Id>>): FeatureRecordOf<Id> => ({ ...record(id, parent), ...extra });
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
    expect(effectiveFeatures({}, featureRecords, { plan: "standard", availability: { "members-directory": "unavailable" } })).toEqual(["discussions", "discussion-photos", "meetups", "find-a-time", "meetup-feedback", "attendee-names", "chat"]);
    expect(effectiveFeatures({}, featureRecords, standard)).toEqual(["members-directory", "discussions", "discussion-photos", "meetups", "find-a-time", "meetup-feedback", "attendee-names", "chat"]);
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
