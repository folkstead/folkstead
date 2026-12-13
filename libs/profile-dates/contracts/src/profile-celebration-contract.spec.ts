import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  celebrationConsentSchema, celebrationModeSchema, celebrationSettingsSchema, putCelebrationConsentSchema, selfProfileDatesSchema,
  updateCelebrationSettingsSchema,
} from "./index.js";

const fieldId = randomUUID();
const off = { celebrations: "off", fieldId: null } as const;

describe("celebration settings", () => {
  it("accept on and off only", () => {
    expect(celebrationModeSchema.parse("on")).toBe("on");
    expect(celebrationModeSchema.safeParse("maybe").success).toBe(false);
  });

  it("list eligible fields by stable id and name", () => {
    expect(celebrationSettingsSchema.parse({ celebrations: "on", fieldId, fields: [{ id: fieldId, name: "Sober Date" }] }))
      .toEqual({ celebrations: "on", fieldId, fields: [{ id: fieldId, name: "Sober Date" }] });
    expect(celebrationSettingsSchema.safeParse({ ...off, fields: [{ id: "x", name: "Date" }] }).success).toBe(false);
    expect(celebrationSettingsSchema.safeParse({ ...off, fields: [], extra: true }).success).toBe(false);
  });

  it("need a field to turn on and carry the values the change expects", () => {
    expect(updateCelebrationSettingsSchema.safeParse({ celebrations: "on", fieldId, expected: off }).success).toBe(true);
    expect(updateCelebrationSettingsSchema.safeParse({ celebrations: "off", fieldId: null, expected: off }).success).toBe(true);
    expect(updateCelebrationSettingsSchema.safeParse({ celebrations: "off", fieldId, expected: off }).success).toBe(true);
    expect(updateCelebrationSettingsSchema.safeParse({ celebrations: "on", fieldId: null, expected: off }).success).toBe(false);
    expect(updateCelebrationSettingsSchema.safeParse({ celebrations: "on", fieldId }).success).toBe(false);
    expect(updateCelebrationSettingsSchema.safeParse({ celebrations: "on", fieldId, expected: { celebrations: "on" } }).success).toBe(false);
    expect(updateCelebrationSettingsSchema.safeParse({ celebrations: "on", fieldId, expected: off, extra: 1 }).success).toBe(false);
  });
});

describe("celebration consent", () => {
  it("is a boolean on its own", () => {
    expect(putCelebrationConsentSchema.parse({ consent: true })).toEqual({ consent: true });
    expect(putCelebrationConsentSchema.safeParse({}).success).toBe(false);
    expect(putCelebrationConsentSchema.safeParse({ consent: "yes" }).success).toBe(false);
    expect(putCelebrationConsentSchema.safeParse({ consent: true, fieldId }).success).toBe(false);
    expect(celebrationConsentSchema.parse({ consent: false })).toEqual({ consent: false });
  });

  it("appears on the self profile only as the member's own state, or null", () => {
    const self = { revision: 1, membershipId: randomUUID(), displayName: "Sam", photoVersion: null, layout: { sections: [] }, fields: [], inactiveEntries: [] };
    expect(selfProfileDatesSchema.parse({ ...self, celebration: null }).celebration).toBeNull();
    expect(selfProfileDatesSchema.parse({ ...self, celebration: { fieldId, celebrations: "off", consent: true } }).celebration)
      .toEqual({ fieldId, celebrations: "off", consent: true });
    expect(selfProfileDatesSchema.safeParse(self).success).toBe(false);
  });
});
