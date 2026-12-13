import { expect, it } from "vitest";
import { ApiError } from "#platform/web";
import { photoFileProblem, photoRefusal } from "./message-photo";

it.each([
  ["chat", "Photos are turned off in Community Chat."],
  ["direct", "Photos are turned off in direct messages."],
  ["discussion", "Photos are turned off in Discussions."],
] as const)("names %s when photos are turned off there", (place, message) => {
  expect(photoRefusal(new ApiError(404, "CHAT_PHOTOS_DISABLED"), place)).toBe(message);
});

it("explains each other refusal the same way in every place, and ignores failures that are not about the photo", () => {
  expect(photoRefusal(new ApiError(413), "direct")).toBe("This photo is too large. Choose one under 8 MB.");
  expect(photoRefusal(new ApiError(429), "discussion")).toBe("You can send 30 photos an hour. Try again later.");
  expect(photoRefusal(new ApiError(400, "INVALID_CHAT_PHOTO"), "chat")).toBe("We couldn’t use this photo. Choose a JPEG, PNG, or WebP image.");
  expect(photoRefusal(new ApiError(404, "CHAT_PHOTO_NOT_FOUND"), "chat")).toBe("We couldn’t send this photo. Add it again.");
  expect(photoRefusal(new ApiError(500), "chat")).toBeUndefined();
  expect(photoRefusal(new TypeError("Offline"), "chat")).toBeUndefined();
});

it("accepts JPEG, PNG, and WebP up to 8 MB and says why anything else is refused", () => {
  const file = (type: string, size: number) => Object.defineProperty(new File([new Uint8Array(1)], "p", { type }), "size", { value: size });
  expect(photoFileProblem(file("image/jpeg", 8 * 1024 * 1024))).toBeUndefined();
  expect(photoFileProblem(file("image/png", 1))).toBeUndefined();
  expect(photoFileProblem(file("image/webp", 1))).toBeUndefined();
  expect(photoFileProblem(file("image/heic", 1))).toBe("This file is not a photo. Choose a JPEG, PNG, or WebP image.");
  expect(photoFileProblem(file("image/jpeg", 8 * 1024 * 1024 + 1))).toBe("This photo is too large. Choose one under 8 MB.");
});
