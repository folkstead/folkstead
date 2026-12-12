import { beforeEach, expect, it } from "vitest";
import { clearListMemory, rememberCount, skeletonCount } from "./list-memory";

beforeEach(clearListMemory);

it("uses the list's limit on a first load, else a typical few", () => {
  expect(skeletonCount("upcoming", undefined, 5)).toBe(5);
  expect(skeletonCount("upcoming", undefined)).toBe(3);
  expect(skeletonCount("upcoming", undefined, 50)).toBe(10);
});

it("shows as many rows as the list last showed, and at least one", () => {
  rememberCount("upcoming", undefined, 2);
  expect(skeletonCount("upcoming", undefined, 5)).toBe(2);
  rememberCount("upcoming", undefined, 0);
  expect(skeletonCount("upcoming", undefined, 5)).toBe(1);
  rememberCount("upcoming", undefined, 40);
  expect(skeletonCount("upcoming", undefined, 5)).toBe(10);
});

it("keeps lists apart, and forgets community lists when another community is used", () => {
  rememberCount("direct", "north", 4);
  rememberCount("switcher", undefined, 6);
  expect(skeletonCount("direct", "north")).toBe(4);
  expect(skeletonCount("direct", "south")).toBe(3);
  expect(skeletonCount("direct", "north")).toBe(3);
  expect(skeletonCount("switcher", undefined)).toBe(6);
});

it("forgets everything on sign-out", () => {
  rememberCount("direct", "north", 4);
  rememberCount("switcher", undefined, 6);
  clearListMemory();
  expect(skeletonCount("direct", "north")).toBe(3);
  expect(skeletonCount("switcher", undefined)).toBe(3);
});
