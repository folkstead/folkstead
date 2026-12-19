import { formatFullTime } from "./near-time";
import { localZone } from "./time-zone";
import { useNow } from "./use-now";

/** A time that keeps reading right while the page stays open, with the full date as its title. */
export function NearTime({ at, format, className }: {
  at: string;
  /** How it reads, such as `formatNearStart` or `formatNearPosted`. */
  format: (value: string, timeZone: string, now: number) => string;
  className?: string;
}) {
  const now = useNow();
  const zone = localZone();
  return <time className={className} dateTime={at} title={formatFullTime(at, zone)}>{format(at, zone, now)}</time>;
}
