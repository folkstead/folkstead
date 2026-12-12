import { beforeEach, expect, it, vi } from "vitest";
import type { SharedMeetup } from "@folkstead/contracts/meetup";
import {
  chatAttachment, chatIncoming, clearChatDrafts, enterChatCommunity, sameAttachment, saveChatAttachment, saveChatIncoming,
  stageChatMeetup, stageChatThread, takeChatAttachment,
} from "./draft-store";
import type { ChatDraftAttachment } from "./draft-store";

const meetup: SharedMeetup = {
  id: "11ebc2cf-0cff-417b-94c8-394d56cae67e", title: "Garden Meetup", mode: "in-person",
  status: "proposed", startAt: "2040-01-15T20:00:00.000Z", durationMinutes: 60,
  planningZone: "America/New_York", version: 1,
};
const thread = { id: "11ebc2cf-0cff-417b-94c8-394d56cae67e", title: "Garden planning" };
const meetupAttachment: ChatDraftAttachment = { kind: "meetup", meetup };
const threadAttachment: ChatDraftAttachment = { kind: "thread", thread };

beforeEach(() => clearChatDrafts());

it("hands a staged attachment over once, for the community that staged it", () => {
  stageChatThread("north", thread);
  expect(takeChatAttachment("south")).toBeUndefined();
  stageChatThread("north", thread);
  expect(takeChatAttachment("north")).toEqual(threadAttachment);
  expect(takeChatAttachment("north")).toBeUndefined();
  stageChatMeetup("north", meetup);
  expect(takeChatAttachment("north")).toEqual(meetupAttachment);
});

it("drops staged, attached, and undecided items when the community changes", () => {
  stageChatThread("north", thread);
  saveChatAttachment("north:member:community", meetupAttachment);
  saveChatIncoming("north:member:community", threadAttachment);
  enterChatCommunity("south");
  expect(takeChatAttachment("south")).toBeUndefined();
  expect(chatAttachment("north:member:community")).toBeUndefined();
  expect(chatIncoming("north:member:community")).toBeUndefined();
});

it("clears every attachment on sign-out", () => {
  enterChatCommunity("north");
  stageChatMeetup("north", meetup);
  saveChatAttachment("k", threadAttachment);
  saveChatIncoming("k", meetupAttachment);
  clearChatDrafts();
  expect(chatAttachment("k")).toBeUndefined();
  expect(chatIncoming("k")).toBeUndefined();
  expect(takeChatAttachment("north")).toBeUndefined();
});

it("treats the same kind and identifier as the same attachment", () => {
  expect(sameAttachment(threadAttachment, { kind: "thread", thread: { ...thread, title: "Renamed" } })).toBe(true);
  expect(sameAttachment(meetupAttachment, { kind: "meetup", meetup: { ...meetup, title: "Renamed" } })).toBe(true);
  expect(sameAttachment(meetupAttachment, { kind: "meetup", meetup: { ...meetup, id: "0922a235-86a7-4b9f-8b69-bbd81dc6b17d" } })).toBe(false);
  expect(sameAttachment(threadAttachment, { kind: "thread", thread: { ...thread, id: "0922a235-86a7-4b9f-8b69-bbd81dc6b17d" } })).toBe(false);
  expect(sameAttachment(meetupAttachment, threadAttachment)).toBe(false);
});

it("frees a chosen photo's preview when drafts are cleared, and tells photos apart by upload key", () => {
  const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  const file = new File([new Uint8Array(1)], "a.jpg", { type: "image/jpeg" });
  const photo: ChatDraftAttachment = { kind: "photo", file, previewUrl: "blob:one", uploadKey: "key-one" };
  saveChatAttachment("scope", photo);
  expect(sameAttachment(photo, { ...photo, previewUrl: "blob:other" })).toBe(true);
  expect(sameAttachment(photo, { ...photo, uploadKey: "key-two" })).toBe(false);
  expect(sameAttachment(photo, meetupAttachment)).toBe(false);
  clearChatDrafts();
  expect(revoke).toHaveBeenCalledWith("blob:one");
  expect(chatAttachment("scope")).toBeUndefined();
  revoke.mockRestore();
});
