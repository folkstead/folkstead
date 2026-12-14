import { describe, expect, it, vi } from "vitest";
import { notificationDestination, notificationToShow } from "./notification-worker";

const target = { deviceId: "6613b23f-4b62-4e00-8951-3ee601895bf2", messageId: "0f83fc6c-b09d-4049-aa8b-5aa4f183ba56" };
const push = { ...target, tag: "d327189d-0cc2-4db4-a453-630124f140ea" };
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

  it("keeps an unconfirmed push silent and uses the start page for an alert already shown", async () => {
    const offline = () => Promise.resolve(undefined);
    expect(await notificationToShow(push, offline, away)).toBeUndefined();
    expect(await notificationDestination(null, offline)).toBe("/");
    expect(await notificationDestination(target, offline)).toBe("/");
  });

  it("stays silent for a different session, lost access, or a focused conversation", async () => {
    const denied = () => Promise.resolve<false>(false);
    expect(await notificationToShow(push, denied, away)).toBeUndefined();
    expect(await notificationDestination(target, denied)).toBeUndefined();
    expect(await notificationToShow(push, lookup, (current) => Promise.resolve(current === path))).toBeUndefined();
  });

  it("carries the issued timing revision to the authenticated lookup", async () => {
    const lookup = vi.fn(() => Promise.resolve<false>(false));
    expect(await notificationToShow({ ...push, timingRevision: 4 }, lookup, away)).toBeUndefined();
    expect(lookup).toHaveBeenCalledWith({ ...target, timingRevision: 4 });
    lookup.mockClear();
    expect(await notificationToShow({ ...push, timingRevision: "4" }, lookup, away)).toBeUndefined();
    expect(lookup).not.toHaveBeenCalled();
  });

  it("validates Quick Invite paths and keeps unconfirmed timing silent", async () => {
    const quickInvite = { ...target, kind: "quick-invite", timingRevision: 12 };
    const payload = { ...quickInvite, tag: push.tag };
    const invitePath = "/c/sunday-table/meetups/quick-invites/0441457b-874c-4242-8454-3e4ec3df211d";
    const confirmed = vi.fn(() => Promise.resolve({ ...alert, path: invitePath }));
    const notice = await notificationToShow(payload, confirmed, away);
    expect(confirmed).toHaveBeenCalledWith(quickInvite);
    expect(notice?.data).toEqual(quickInvite);
    expect(await notificationDestination(notice?.data, confirmed)).toBe(invitePath);
    expect(await notificationToShow(payload, lookup, away)).toBeUndefined();
    expect(await notificationToShow(payload, () => Promise.resolve(undefined), away)).toBeUndefined();
    confirmed.mockClear();
    expect(await notificationToShow({ ...push, kind: "quick-invite" }, confirmed, away)).toBeUndefined();
    expect(confirmed).not.toHaveBeenCalled();
  });

  it("shows only generic wording on an unreachable Chat lookup and routes an offline tap to the start page", async () => {
    const reference = { ...push, kind: "chat", timingRevision: 2 };
    const offline = () => Promise.resolve(undefined);
    const notice = await notificationToShow(reference, offline, away);
    expect(notice).toEqual({ title: "Folkstead", body: "New activity", data: null, tag: push.tag });
    expect(await notificationDestination(notice?.data, offline)).toBe("/");
    expect(await notificationToShow(reference, () => Promise.resolve<false>(false), away)).toBeUndefined();
  });

  it("allows confirmed feed or direct destinations and suppresses a focused feed", async () => {
    const reference = { ...target, kind: "chat", timingRevision: 2 };
    const payload = { ...reference, tag: push.tag };
    for (const address of ["/c/sunday-table/chat", "/c/sunday-table/chat/announcements", path]) {
      const confirmed = vi.fn(() => Promise.resolve({ ...alert, path: address }));
      expect(await notificationToShow(payload, confirmed, (current) => Promise.resolve(current === address))).toBeUndefined();
      const notice = await notificationToShow(payload, confirmed, away);
      expect(notice?.data).toEqual(reference);
      expect(await notificationDestination(notice?.data, confirmed)).toBe(address);
      expect(confirmed).toHaveBeenLastCalledWith(reference, "open");
    }
    const invalid = () => Promise.resolve({ ...alert, path: "/c/sunday-table/chat/announcements/elsewhere" });
    expect(await notificationToShow(payload, invalid, away)).toBeUndefined();
  });

  it("claims the Daily Check-in display and only opens the confirmed community Home", async () => {
    const reference = { ...target, kind: "daily-check-in", timingRevision: 3 };
    const payload = { ...reference, tag: push.tag };
    const current = { path: "/c/sunday-table/home", title: "Check in", body: "How is your day?" };
    const session = vi.fn(() => Promise.resolve(current));
    const notice = await notificationToShow(payload, session, () => Promise.resolve(true));
    expect(session).toHaveBeenCalledWith(reference, "display");
    expect(notice).toMatchObject({ title: current.title, data: reference });
    expect(await notificationDestination(notice?.data, session)).toBe(current.path);
    expect(session).toHaveBeenCalledWith(reference, "open");
    expect(await notificationToShow(payload, lookup, away)).toBeUndefined();
    expect(await notificationToShow(payload, () => Promise.resolve(undefined), away)).toBeUndefined();
    expect(await notificationToShow({ ...push, kind: "daily-check-in" }, session, away)).toBeUndefined();
  });

  it("opens Meetup and ballot alerts only with a confirmed session and a scoped destination", async () => {
    const payload = { ...push, kind: "meetup", timingRevision: 3 };
    const meetup = `/c/sunday-table/meetups/${push.messageId}`;
    const ballot = `/c/sunday-table/meetups/ballots/${push.messageId}`;
    for (const path of [meetup, ballot]) {
      const confirmed = () => Promise.resolve({ ...alert, path });
      const notice = await notificationToShow(payload, confirmed, away);
      expect(notice?.title).toBe(alert.title);
      expect(await notificationDestination(notice?.data, confirmed)).toBe(path);
      expect(await notificationToShow(payload, confirmed, (focused) => Promise.resolve(focused === path))).toBeUndefined();
    }
    expect(await notificationToShow(payload, lookup, away)).toBeUndefined();
    expect(await notificationToShow(payload, () => Promise.resolve(undefined), away)).toBeUndefined();
    expect(await notificationDestination(payload, () => Promise.resolve(undefined))).toBe("/");
    expect(await notificationDestination(payload, () => Promise.resolve<false>(false))).toBeUndefined();
  });

  it("requires a current session and Home destination for a synthetic test", async () => {
    const testPush = { ...push, kind: "test", timingRevision: 0 };
    const home = "/c/sunday-table/home";
    const confirmed = () => Promise.resolve({ path: home, title: "Folkstead", body: "New activity" });
    const display = await notificationToShow(testPush, confirmed, () => Promise.resolve(true));
    expect(display?.data).toMatchObject({ kind: "test", timingRevision: 0 });
    expect(await notificationDestination(display?.data, confirmed)).toBe(home);
    expect(await notificationToShow(testPush, lookup, away)).toBeUndefined();
    expect(await notificationToShow(testPush, () => Promise.resolve(false), away)).toBeUndefined();
    expect(await notificationToShow({ ...testPush, timingRevision: undefined }, confirmed, away)).toBeUndefined();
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
