import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  celebrationConsentSchema, celebrationSettingsSchema, putCelebrationConsentSchema, selfProfileDatesSchema,
  updateCelebrationSettingsSchema,
} from "./index.js";

const fieldId = randomUUID();
const none = { fieldId: null } as const;

describe("celebration settings", () => {
  it("list eligible fields by stable id and name, with the chosen one", () => {
    expect(celebrationSettingsSchema.parse({ fieldId, fields: [{ id: fieldId, name: "Sober Date" }] }))
      .toEqual({ fieldId, fields: [{ id: fieldId, name: "Sober Date" }] });
    expect(celebrationSettingsSchema.safeParse({ ...none, fields: [{ id: "x", name: "Date" }] }).success).toBe(false);
    expect(celebrationSettingsSchema.safeParse({ ...none, fields: [], extra: true }).success).toBe(false);
  });

  it("have no switch of their own: Celebrations is a feature", () => {
    expect(celebrationSettingsSchema.safeParse({ celebrations: "on", fieldId, fields: [] }).success).toBe(false);
    expect(updateCelebrationSettingsSchema.safeParse({ celebrations: "on", fieldId, expected: none }).success).toBe(false);
  });

  it("choose a field or none, and carry the value the change expects", () => {
    expect(updateCelebrationSettingsSchema.safeParse({ fieldId, expected: none }).success).toBe(true);
    expect(updateCelebrationSettingsSchema.safeParse({ fieldId: null, expected: { fieldId } }).success).toBe(true);
    expect(updateCelebrationSettingsSchema.safeParse({ fieldId }).success).toBe(false);
    expect(updateCelebrationSettingsSchema.safeParse({ fieldId, expected: {} }).success).toBe(false);
    expect(updateCelebrationSettingsSchema.safeParse({ fieldId, expected: none, extra: 1 }).success).toBe(false);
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
    expect(selfProfileDatesSchema.parse({ ...self, celebration: { fieldId, consent: true } }).celebration).toEqual({ fieldId, consent: true });
    expect(selfProfileDatesSchema.safeParse({ ...self, celebration: { fieldId, celebrations: "on", consent: true } }).success).toBe(false);
    expect(selfProfileDatesSchema.safeParse(self).success).toBe(false);
  });
});
