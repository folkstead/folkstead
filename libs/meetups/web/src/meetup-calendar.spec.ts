import { expect, it } from "vitest";
import { formatMeetupCalendar } from "./meetup-calendar";

it("escapes the event title and folds UTF-8 calendar lines without splitting characters", () => {
  const prefix = "a".repeat(64);
  const id = "32fefb6c-9f10-4216-ad72-e182c2e36d02";
  const url = new URL(`https://example.test/c/a-community-with-a-longer-slug/meetups/${id}`);
  const calendar = formatMeetupCalendar({
    id, title: `${prefix}🌻 Café, July; notes\\folder\r\nATTENDEE:injected\rMore\nFinish\0`,
    startAt: "2030-11-03T05:30:00.000Z", durationMinutes: 60,
  }, url);

  expect(calendar).toContain(`SUMMARY:${prefix}\r\n 🌻 Café`);
  expect(calendar).not.toMatch(/(?<!\r)\n|\r(?!\n)/);
  expect(calendar.split("\r\n").every(line => new TextEncoder().encode(line).byteLength <= 75)).toBe(true);
  expect(calendar.replace(/\r\n /g, "").split("\r\n")).toEqual([
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Folkstead//Meetups//EN", "BEGIN:VEVENT",
    `UID:${id}`, expect.stringMatching(/^DTSTAMP:\d{8}T\d{6}Z$/),
    "DTSTART:20301103T053000Z", "DTEND:20301103T063000Z",
    `SUMMARY:${prefix}🌻 Café\\, July\\; notes\\\\folder\\nATTENDEE:injected\\nMore\\nFinish`,
    `URL:${url.href}`, "END:VEVENT", "END:VCALENDAR", "",
  ]);
});
