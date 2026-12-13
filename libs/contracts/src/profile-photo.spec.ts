import { describe, expect, it } from "vitest";
import { cropRectangle, photoVersionSchema, profilePhotoCropSchema, profilePhotoSchema } from "./profile-photo.js";

describe("profilePhotoCropSchema", () => {
  it("reads query-string fractions", () => {
    expect(profilePhotoCropSchema.parse({ x: "0.25", y: "0", size: "1" })).toEqual({ x: 0.25, y: 0, size: 1 });
  });

  it.each([
    { x: "-0.1", y: "0", size: "1" },
    { x: "1.1", y: "0", size: "1" },
    { x: "0", y: "2", size: "1" },
    { x: "0", y: "0", size: "0" },
    { x: "0", y: "0", size: "1.5" },
    { x: "abc", y: "0", size: "1" },
    { x: "", y: "0", size: "1" },
    { x: "Infinity", y: "0", size: "1" },
    { x: "0", y: "0" },
    { x: ["0", "1"], y: "0", size: "1" },
  ])("rejects %j", (crop) => {
    expect(profilePhotoCropSchema.safeParse(crop).success).toBe(false);
  });
});

describe("cropRectangle", () => {
  it("sizes the square from the shorter side", () => {
    expect(cropRectangle({ x: 0.5, y: 0, size: 0.5 }, 200, 100)).toEqual({ left: 100, top: 0, side: 50 });
  });

  it("takes the whole shorter side", () => {
    expect(cropRectangle({ x: 0, y: 0, size: 1 }, 200, 100)).toEqual({ left: 0, top: 0, side: 100 });
  });

  it("allows a square that overruns by a pixel and clamps it inside", () => {
    expect(cropRectangle({ x: 1 / 3 + 0.002, y: 0, size: 1 }, 300, 200)).toEqual({ left: 100, top: 0, side: 200 });
  });

  it("refuses a square that does not fit", () => {
    expect(cropRectangle({ x: 0.9, y: 0, size: 1 }, 200, 100)).toBeUndefined();
    expect(cropRectangle({ x: 0, y: 0.5, size: 1 }, 100, 100)).toBeUndefined();
  });

  it("never returns an empty square", () => {
    expect(cropRectangle({ x: 0, y: 0, size: 0.0001 }, 100, 100)).toEqual({ left: 0, top: 0, side: 1 });
  });
});

describe("profile photo responses", () => {
  it("accepts only a 16-digit lower-case hex version", () => {
    expect(photoVersionSchema.safeParse("0123456789abcdef").success).toBe(true);
    expect(photoVersionSchema.safeParse("0123456789ABCDEF").success).toBe(false);
    expect(photoVersionSchema.safeParse("abc").success).toBe(false);
    expect(profilePhotoSchema.safeParse({ photoVersion: "0123456789abcdef", extra: 1 }).success).toBe(false);
  });
});
