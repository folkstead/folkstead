import { CapacitorCalendar } from "@ebarooni/capacitor-calendar";
import type { CheckAllPermissionsResult } from "@ebarooni/capacitor-calendar";
import type { CalendarAccess, DeviceCalendar, DeviceCalendarEvent } from "./device-calendar";

function toAccess({ readCalendar, writeCalendar }: Pick<CheckAllPermissionsResult, "readCalendar" | "writeCalendar">): CalendarAccess {
  if (readCalendar === "granted" && writeCalendar === "granted") return "granted";
  if (readCalendar === "denied" || writeCalendar === "denied") return "denied";
  return "prompt";
}

const timing = (event: DeviceCalendarEvent) => ({ title: event.title, startDate: event.startAt, endDate: event.endAt, isAllDay: false });

/** Writes Meetups to the phone's default calendar through the Capacitor calendar plugin (Android now, iOS later). Native app only. */
export const pluginCalendar: DeviceCalendar = {
  access: async () => toAccess(await CapacitorCalendar.checkAllPermissions()),
  async requestAccess() {
    await CapacitorCalendar.requestFullCalendarAccess();
    return toAccess(await CapacitorCalendar.checkAllPermissions());
  },
  async create(event) {
    const { id } = await CapacitorCalendar.createEvent({
      ...timing(event),
      // Android's calendar has no URL field, so the link goes in the notes; iOS also shows the url field.
      description: event.url,
      url: event.url,
    });
    if (id === null) throw new Error("The phone calendar did not return an event id.");
    return id;
  },
  async update(eventId, event) {
    // The link never changes, and an omitted description leaves the member's own notes untouched.
    await CapacitorCalendar.modifyEvent({ id: eventId, ...timing(event) });
  },
  async remove(eventId) {
    await CapacitorCalendar.deleteEvent({ id: eventId });
  },
  async exists(eventId) {
    const { event } = await CapacitorCalendar.getEventById({ id: eventId });
    return event !== null;
  },
};
