export type CalendarAccess = "granted" | "denied" | "prompt";

/** What Folkstead writes to a phone calendar event: the same facts as the calendar file. Times are epoch milliseconds. */
export type DeviceCalendarEvent = { title: string; startAt: number; endAt: number; url: string };

/** The phone's calendar. Android implements it now; iOS implements the same interface later. */
export interface DeviceCalendar {
  access(): Promise<CalendarAccess>;
  requestAccess(): Promise<CalendarAccess>;
  /** Creates the event and returns the device's identifier for it. */
  create(event: DeviceCalendarEvent): Promise<string>;
  update(eventId: string, event: DeviceCalendarEvent): Promise<void>;
  remove(eventId: string): Promise<void>;
  exists(eventId: string): Promise<boolean>;
}
