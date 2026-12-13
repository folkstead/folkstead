import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  dismissRequiredProfileSchema, profileDateSettingsSchema, requiredProfileCountsSchema, requiredProfileSchema,
  selfProfileDatesSchema, sharedMemberProfileSchema, updateProfileDateSettingsSchema,
} from "./index.js";

const base = { id: randomUUID(), name: "Field", helpText: "", archived: false };
const optionId = randomUUID();
const definitions = [
  { ...base, type: "date", format: "month-day", sharing: "member-chooses" },
  { ...base, type: "choice", sharing: "community-visible", selection: "single", options: [{ id: optionId, label: "One" }] },
  { ...base, type: "text", sharing: "community-visible", format: "short" },
  { ...base, type: "link", sharing: "community-visible" },
  { ...base, type: "phone", sharing: "only-me" },
  { ...base, type: "email", sharing: "only-me" },
];
const layout = { sections: [] };

describe("required field definitions", () => {
  it("default to optional for every type on input", () => {
    for (const definition of definitions) {
      const parsed = updateProfileDateSettingsSchema.parse({ expectedRevision: 0, fields: [definition], layout: { sections: [{ id: randomUUID(), name: "S", fieldIds: [], subsections: [] }] } });
      expect(parsed.fields[0]?.required).toBe(false);
    }
  });

  it("accept required for every type", () => {
    for (const definition of definitions) {
      const parsed = profileDateSettingsSchema.parse({ revision: 1, fields: [{ ...definition, required: true }], layout });
      expect(parsed.fields[0]?.required).toBe(true);
    }
    expect(profileDateSettingsSchema.safeParse({ revision: 1, fields: [{ ...definitions[0], required: "yes" }], layout }).success).toBe(false);
  });

  it("appear in self-edit fields but not in shared fields or inactive entries", () => {
    const self = selfProfileDatesSchema.safeParse({
      revision: 1, membershipId: randomUUID(), displayName: "Sam", photoVersion: null, layout,
      fields: [{
        id: base.id, name: "Birthday", helpText: "", type: "date", format: "month-day", sharing: "member-chooses", required: true,
        value: null, shared: false, recipients: [], version: 0,
      }],
      inactiveEntries: [], celebration: null,
    });
    expect(self.success).toBe(true);
    const inactive = selfProfileDatesSchema.safeParse({
      revision: 1, membershipId: randomUUID(), displayName: "Sam", photoVersion: null, layout, fields: [], celebration: null,
      inactiveEntries: [{ id: base.id, name: "Birthday", helpText: "", type: "date", format: "month-day", required: true, value: "05-17", version: 1 }],
    });
    expect(inactive.success).toBe(false);
    const shared = sharedMemberProfileSchema.safeParse({
      displayName: "Sam", photoVersion: null, isViewer: false, layout, fields: [{
        id: base.id, name: "Birthday", type: "date", format: "month-day", required: true, value: "05-17", audience: "community-members",
      }],
    });
    expect(shared.success).toBe(false);
  });
});

describe("required responses", () => {
  it("carry only field IDs and names", () => {
    const body = { missing: [{ id: randomUUID(), name: "Phone" }], dismissed: false };
    expect(requiredProfileSchema.parse(body)).toEqual(body);
    expect(requiredProfileSchema.safeParse({ ...body, missing: [{ ...body.missing[0], value: "+14155550106" }] }).success).toBe(false);
    expect(requiredProfileSchema.safeParse({ ...body, membershipId: randomUUID() }).success).toBe(false);
  });

  it("carry only counts, never names or values", () => {
    const body = { fields: [{ fieldId: randomUUID(), missing: 3 }] };
    expect(requiredProfileCountsSchema.parse(body)).toEqual(body);
    expect(requiredProfileCountsSchema.safeParse({ fields: [{ ...body.fields[0], name: "Phone" }] }).success).toBe(false);
    expect(requiredProfileCountsSchema.safeParse({ fields: [{ ...body.fields[0], members: [randomUUID()] }] }).success).toBe(false);
    expect(requiredProfileCountsSchema.safeParse({ fields: [{ fieldId: randomUUID(), missing: -1 }] }).success).toBe(false);
  });

  it("accept a dismissal of field IDs only", () => {
    const fieldIds = [randomUUID()];
    expect(dismissRequiredProfileSchema.parse({ fieldIds })).toEqual({ fieldIds });
    expect(dismissRequiredProfileSchema.safeParse({ fieldIds: ["nope"] }).success).toBe(false);
    expect(dismissRequiredProfileSchema.safeParse({ fieldIds, extra: 1 }).success).toBe(false);
  });
});
