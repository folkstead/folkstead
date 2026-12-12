import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { profileDateSettingsSchema, profileSectionIconSchema, profileSectionIcons, updateProfileDateSettingsSchema } from "../../../../libs/contracts/src/profile-dates.js";

const section = (extra: object = {}) => ({ id: randomUUID(), name: "Celebrations", fieldIds: [], subsections: [], ...extra });
const update = (sections: object[]) => ({ expectedRevision: 0, fields: [], layout: { fieldIds: [], sections } });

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
  expect(profileDateSettingsSchema.safeParse({ revision: 0, fields: [], layout: { fieldIds: [], sections: [section({ icon: "leaf" })] } }).success).toBe(true);
});
