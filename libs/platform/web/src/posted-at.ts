/** When a message, post, or reply was posted: a medium date with a short time in the viewer's zone, with no zone name. */
export function formatPostedAt(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

/** A day with no time, such as when a report was sent or expires: a medium date in the viewer's zone. */
export function formatDay(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value));
}
