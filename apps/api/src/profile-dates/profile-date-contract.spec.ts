import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  formatProfilePhone, normalizeProfileEmail, normalizeProfilePhone, profileDateSettingsSchema, profileSectionIconSchema, profileSectionIcons,
  putProfileEmailEntrySchema, putProfilePhoneEntrySchema, updateProfileDateSettingsSchema,
} from "../../../../libs/contracts/src/profile-dates.js";

const section = (extra: object = {}) => ({ id: randomUUID(), name: "Celebrations", fieldIds: [], subsections: [], ...extra });
const update = (sections: object[]) => ({ expectedRevision: 0, fields: [], layout: { sections } });

it("offers the sixteen section icons in picker order", () => {
  expect(profileSectionIcons).toEqual([
    "calendar", "cake", "heart", "star", "gift", "home", "users", "graduation-cap",
    "briefcase", "plane", "sparkles", "leaf", "flag", "paw-print", "trophy", "info",
  ]);
  expect(profileSectionIconSchema.safeParse("cake").success).toBe(true);
  expect(profileSectionIconSchema.safeParse("skull").success).toBe(false);
});

it("accepts a section icon, rejects unknown icons, and treats a missing icon as unset", () => {
  const chosen = updateProfileDateSettingsSchema.parse(update([section({ icon: "cake" })]));
  expect(chosen.layout.sections[0]?.icon).toBe("cake");
  expect(updateProfileDateSettingsSchema.safeParse(update([section({ icon: "skull" })])).success).toBe(false);
  expect(updateProfileDateSettingsSchema.parse(update([section({ icon: null })])).layout.sections[0]?.icon).toBeNull();
  expect(updateProfileDateSettingsSchema.parse(update([section()])).layout.sections[0]?.icon).toBeNull();
});

it("does not give subsections an icon", () => {
  const subsection = { id: randomUUID(), name: "Kids", fieldIds: [] };
  expect(updateProfileDateSettingsSchema.safeParse(update([section({ subsections: [{ ...subsection, icon: "cake" }] })])).success).toBe(false);
  expect(profileDateSettingsSchema.safeParse({ revision: 0, fields: [], layout: { sections: [section({ icon: "leaf" })] } }).success).toBe(true);
});

describe("phone and email values", () => {
  it("normalizes national and international phone numbers to E.164", () => {
    expect(normalizeProfilePhone("(415) 555-0106", "US")).toBe("+14155550106");
    expect(normalizeProfilePhone("+1 415 555 0106")).toBe("+14155550106");
    expect(normalizeProfilePhone("020 7946 0958", "GB")).toBe("+442079460958");
    expect(formatProfilePhone("+14155550106")).toBe("(415) 555-0106");
    expect(formatProfilePhone("+442079460958")).toBe("020 7946 0958");
    expect(formatProfilePhone("+80012345678")).toBe("+800 1234 5678");
    expect(formatProfilePhone("not stored")).toBe("not stored");
  });

  it("rejects numbers that are too short, malformed, or lack a country", () => {
    expect(normalizeProfilePhone("555", "US")).toBeNull();
    expect(normalizeProfilePhone("not a number", "US")).toBeNull();
    expect(normalizeProfilePhone("415 555 0106")).toBeNull();
    expect(normalizeProfilePhone("+1 000 000 0000")).toBeNull();
  });

  it("trims emails and lowercases the domain only", () => {
    expect(normalizeProfileEmail("  Sam.Smith@Example.COM ")).toBe("Sam.Smith@example.com");
    expect(normalizeProfileEmail("nope")).toBeNull();
    expect(normalizeProfileEmail("a@b")).toBeNull();
    expect(normalizeProfileEmail("a".repeat(250) + "@example.com")).toBeNull();
  });

  it("accepts phone and email field definitions without settings and rejects extra keys", () => {
    const base = { id: randomUUID(), name: "Phone", helpText: "", archived: false, sharing: "selected-or-community" };
    const fields = (field: object) => ({ revision: 0, fields: [field], layout: { sections: [] } });
    expect(profileDateSettingsSchema.safeParse(fields({ ...base, type: "phone" })).success).toBe(true);
    expect(profileDateSettingsSchema.safeParse(fields({ ...base, type: "email" })).success).toBe(true);
    expect(profileDateSettingsSchema.safeParse(fields({ ...base, type: "email", format: "none" })).success).toBe(false);
    expect(profileDateSettingsSchema.safeParse(fields({ ...base, type: "phone", sharing: "community-visible" })).success).toBe(false);
  });

  it("refuses to share with everyone and selected members at once", () => {
    const body = { expectedRevision: 1, expectedVersion: 0, value: "+14155550106", shared: true, recipientIds: [randomUUID()] };
    expect(putProfilePhoneEntrySchema.safeParse(body).success).toBe(false);
    expect(putProfileEmailEntrySchema.safeParse({ ...body, value: "a@b.co" }).success).toBe(false);
    expect(putProfilePhoneEntrySchema.safeParse({ ...body, shared: false }).success).toBe(true);
  });
});
