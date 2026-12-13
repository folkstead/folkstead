/** The device's IANA time zone, as the browser reports it. */
export function localZone() {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}
