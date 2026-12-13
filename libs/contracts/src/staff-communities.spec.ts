import { describe, expect, it } from "vitest";
import { staffCommunityDetailSchema, staffCommunityListSchema, updateStaffCommunityAccessSchema } from "./staff-communities.js";

const access = { plan: "standard", availability: {} };
const update = { plan: "plus", availability: { "members-directory": "unavailable" }, expected: access };
const id = "0b6f6c1e-0d4e-4f0a-9a52-7d1d9d5f0a11";

describe("updateStaffCommunityAccessSchema", () => {
  it("accepts a plan, availability and the state it was based on", () => {
    expect(updateStaffCommunityAccessSchema.safeParse(update).success).toBe(true);
    expect(updateStaffCommunityAccessSchema.safeParse({ ...update, availability: {} }).success).toBe(true);
  });

  it("rejects an unknown plan, in either state", () => {
    expect(updateStaffCommunityAccessSchema.safeParse({ ...update, plan: "gold" }).success).toBe(false);
    expect(updateStaffCommunityAccessSchema.safeParse({ ...update, expected: { ...access, plan: "gold" } }).success).toBe(false);
  });

  it("rejects an unknown feature id and a bad availability", () => {
    expect(updateStaffCommunityAccessSchema.safeParse({ ...update, availability: { nope: "available" } }).success).toBe(false);
    expect(updateStaffCommunityAccessSchema.safeParse({ ...update, availability: { "members-directory": "maybe" } }).success).toBe(false);
    expect(updateStaffCommunityAccessSchema.safeParse({ ...update, expected: { plan: "standard", availability: { "members-directory": 1 } } }).success).toBe(false);
  });

  it("rejects extra keys and a missing expected state", () => {
    expect(updateStaffCommunityAccessSchema.safeParse({ ...update, extra: 1 }).success).toBe(false);
    expect(updateStaffCommunityAccessSchema.safeParse({ ...update, expected: { ...access, extra: 1 } }).success).toBe(false);
    expect(updateStaffCommunityAccessSchema.safeParse({ plan: "plus", availability: {} }).success).toBe(false);
  });
});

describe("staff community responses", () => {
  it("accept a list and a detail, and reject extra keys", () => {
    expect(staffCommunityListSchema.safeParse({ communities: [{ id, name: "A", slug: "a", plan: "standard", overrides: 0 }] }).success).toBe(true);
    expect(staffCommunityListSchema.safeParse({ communities: [{ id, name: "A", slug: "a", plan: "standard", overrides: -1 }] }).success).toBe(false);
    expect(staffCommunityListSchema.safeParse({ communities: [{ id, name: "A", slug: "a", plan: "standard", overrides: 0, members: 3 }] }).success).toBe(false);
    const detail = {
      id, name: "A", slug: "a", plan: "standard",
      features: [{ id: "members-directory", availability: "unavailable", locked: "plan" }, { id: "x", availability: "follow" }],
      changes: [{ id: "c1", at: "2026-12-13T10:00:00.000Z", by: "Sam", kind: "availability", featureId: "members-directory", from: "follow", to: "unavailable" }],
    };
    expect(staffCommunityDetailSchema.safeParse(detail).success).toBe(true);
    expect(staffCommunityDetailSchema.safeParse({ ...detail, extra: 1 }).success).toBe(false);
    expect(staffCommunityDetailSchema.safeParse({ ...detail, changes: [{ ...detail.changes[0], kind: "other" }] }).success).toBe(false);
  });
});
