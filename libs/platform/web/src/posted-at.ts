/** When a message, post, or reply was posted: a medium date with a short time in the viewer's zone, with no zone name. */
export function formatPostedAt(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}
