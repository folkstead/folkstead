import { describe, expect, it, vi } from "vitest";
import { notificationDestination, notificationToShow } from "./notification-worker";

const target = { deviceId: "6613b23f-4b62-4e00-8951-3ee601895bf2", messageId: "0f83fc6c-b09d-4049-aa8b-5aa4f183ba56" };
const push = { ...target, tag: "d327189d-0cc2-4db4-a453-630124f140ea", title: "Old community name", body: "Old content" };
const path = "/c/sunday-table/chat/messages/0441457b-874c-4242-8454-3e4ec3df211d";
const alert = { path, title: "Sunday Table", body: "New message from Sam" };
const lookup = () => Promise.resolve(alert);
const away = () => Promise.resolve(false);

describe("notification worker", () => {
  it("uses the confirmed session's current details and opens its conversation", async () => {
    const session = vi.fn(lookup);
    const notice = await notificationToShow(push, session, away);
    expect(session).toHaveBeenCalledWith(target);
    expect(notice).toEqual({ title: alert.title, body: alert.body, data: target, tag: push.tag });
    expect(await notificationDestination(notice?.data, session)).toBe(path);
  });

  it("uses generic wording and the start page when offline", async () => {
    const offline = () => Promise.resolve(undefined);
    const notice = await notificationToShow(push, offline, away);
    expect(notice).toEqual({ title: "Folkstead", body: "New activity", data: null, tag: push.tag });
    expect(await notificationDestination(notice?.data, offline)).toBe("/");
    expect(await notificationDestination(target, offline)).toBe("/");
  });

  it("stays silent for a different session, lost access, or a focused conversation", async () => {
    const denied = () => Promise.resolve<false>(false);
    expect(await notificationToShow(push, denied, away)).toBeUndefined();
    expect(await notificationDestination(target, denied)).toBeUndefined();
    expect(await notificationToShow(push, lookup, (current) => Promise.resolve(current === path))).toBeUndefined();
  });

  it("drops invalid push ids and destinations outside the direct conversation route", async () => {
    expect(await notificationToShow({ ...push, deviceId: "../session" }, lookup, away)).toBeUndefined();
    for (const path of ["//example.test/", "/c/sunday-table/chat", "/c/sunday-table/chat/messages/../home", alert.path + "\n"]) {
      const invalid = () => Promise.resolve({ ...alert, path });
      expect(await notificationToShow(push, invalid, away)).toBeUndefined();
      expect(await notificationDestination(target, invalid)).toBeUndefined();
    }
  });
});
