import { beforeEach, describe, expect, it, vi } from "vitest";

const plugin = vi.hoisted(() => ({
  checkAllPermissions: vi.fn(),
  requestFullCalendarAccess: vi.fn(),
  createEvent: vi.fn(),
  modifyEvent: vi.fn(),
  deleteEvent: vi.fn(),
  getEventById: vi.fn(),
}));

vi.mock("@ebarooni/capacitor-calendar", () => ({ CapacitorCalendar: plugin }));

import { pluginCalendar } from "./plugin-calendar";

type State = "granted" | "denied" | "prompt" | "prompt-with-rationale";
const permissions = (readCalendar: State, writeCalendar: State) => ({ readCalendar, writeCalendar, readReminders: "prompt", writeReminders: "prompt" });
const event = { title: "Board games", startAt: 1_800_000_000_000, endAt: 1_800_003_600_000, url: "https://folkstead.app/c/oak/meetups/m1" };
const expectedFields = { title: "Board games", startDate: event.startAt, endDate: event.endAt, isAllDay: false, description: event.url, url: event.url };

beforeEach(() => {
  vi.resetAllMocks();
});

describe("pluginCalendar access", () => {
  it.each([
    ["granted", "granted", "granted"],
    ["granted", "denied", "denied"],
    ["denied", "prompt", "denied"],
    ["granted", "prompt", "prompt"],
    ["prompt", "prompt", "prompt"],
    ["prompt-with-rationale", "granted", "prompt"],
  ] as const)("maps read %s and write %s to %s", async (read, write, expected) => {
    plugin.checkAllPermissions.mockResolvedValue(permissions(read, write));
    await expect(pluginCalendar.access()).resolves.toBe(expected);
  });

  it("requests full calendar access and reports the resulting state", async () => {
    plugin.requestFullCalendarAccess.mockResolvedValue({ result: "granted" });
    plugin.checkAllPermissions.mockResolvedValue(permissions("granted", "granted"));
    await expect(pluginCalendar.requestAccess()).resolves.toBe("granted");
    expect(plugin.requestFullCalendarAccess).toHaveBeenCalledOnce();
  });

  it("reports denied when the member refuses", async () => {
    plugin.requestFullCalendarAccess.mockResolvedValue({ result: "denied" });
    plugin.checkAllPermissions.mockResolvedValue(permissions("denied", "denied"));
    await expect(pluginCalendar.requestAccess()).resolves.toBe("denied");
  });
});

describe("pluginCalendar events", () => {
  it("creates a timed event with exactly the title, times, and link, and returns the id", async () => {
    plugin.createEvent.mockResolvedValue({ id: "42", ics: null });
    await expect(pluginCalendar.create(event)).resolves.toBe("42");
    expect(plugin.createEvent).toHaveBeenCalledWith(expectedFields);
  });

  it("fails when the plugin returns no event id", async () => {
    plugin.createEvent.mockResolvedValue({ id: null, ics: null });
    await expect(pluginCalendar.create(event)).rejects.toThrow("event id");
  });

  it("passes plugin failures through, such as a phone with no calendar", async () => {
    plugin.createEvent.mockRejectedValue(new Error("No calendars available"));
    await expect(pluginCalendar.create(event)).rejects.toThrow("No calendars available");
  });

  it("updates only the title and times, leaving notes and link alone", async () => {
    plugin.modifyEvent.mockResolvedValue(undefined);
    await pluginCalendar.update("42", event);
    expect(plugin.modifyEvent).toHaveBeenCalledWith({ id: "42", title: "Board games", startDate: event.startAt, endDate: event.endAt, isAllDay: false });
  });

  it("removes the event by id", async () => {
    plugin.deleteEvent.mockResolvedValue(undefined);
    await pluginCalendar.remove("42");
    expect(plugin.deleteEvent).toHaveBeenCalledWith({ id: "42" });
  });

  it("finds an event that is still present", async () => {
    plugin.getEventById.mockResolvedValue({ event: { id: "42" } });
    await expect(pluginCalendar.exists("42")).resolves.toBe(true);
    expect(plugin.getEventById).toHaveBeenCalledWith({ id: "42" });
  });

  it("treats a missing or deleted event as gone", async () => {
    plugin.getEventById.mockResolvedValue({ event: null });
    await expect(pluginCalendar.exists("42")).resolves.toBe(false);
  });
});
