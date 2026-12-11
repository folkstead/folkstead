import type { MeetupDetail } from "../../../../../libs/contracts/src/meetup";

type CalendarMeetup = Pick<MeetupDetail, "id" | "title" | "startAt" | "durationMinutes">;

const encoder = new TextEncoder();

function utc(epoch: number) {
  return new Date(epoch).toISOString().replace(/[-:]|\.\d{3}/g, "");
}

function escapeTitle(title: string) {
  return title.toWellFormed()
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "")
    .replace(/[\\,;]/g, "\\$&")
    .replace(/\r\n?|\n/g, "\\n");
}

function foldLine(line: string) {
  let output = "";
  let width = 0;
  for (const character of line) {
    const bytes = encoder.encode(character).byteLength;
    if (width + bytes > 75) {
      output += "\r\n ";
      width = 1;
    }
    output += character;
    width += bytes;
  }
  return output;
}

export function formatMeetupCalendar({ id, title, startAt, durationMinutes }: CalendarMeetup, url: URL) {
  const start = Date.parse(startAt);
  const end = start + durationMinutes * 60_000;
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Folkstead//Meetups//EN",
    "BEGIN:VEVENT",
    `UID:${id}`,
    `DTSTAMP:${utc(Date.now())}`,
    `DTSTART:${utc(start)}`,
    `DTEND:${utc(end)}`,
    `SUMMARY:${escapeTitle(title)}`,
    `URL:${url.href}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].map(foldLine).join("\r\n");
}
