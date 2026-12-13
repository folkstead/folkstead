import { describe, expect, it } from "vitest";
import {
  effectiveFeatures, featureChoice, featureIds, featureRecords, featureSettingSchema, featureSettingsSchema, hasFeature, parseFeatureSwitches,
  subFeatures, updateFeatureSchema,
} from "./features.js";
import type { FeatureRecordOf } from "./features.js";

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
    expect(effectiveFeatures({})).toEqual(["members-directory"]);
    expect(effectiveFeatures({ "members-directory": "off" })).toEqual([]);
    expect(effectiveFeatures({}, tree)).toEqual(["a", "b", "c", "d"]);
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
