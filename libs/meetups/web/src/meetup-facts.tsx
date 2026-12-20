import type { ReactNode } from "react";
import type { MeetupDetail } from "@folkstead/contracts/meetup";
import { Button } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import type { IconName } from "@folkstead/ui/icons";
import { formatCountdown, localZone, useNow } from "#platform/web";
import { meetupDayAndHours } from "./meetup-time";

/** One fact. Its name shows under it unless the value says it already, and is always read first. */
function Fact({ icon, name, named = false, children }: { icon: IconName; name: string; named?: boolean; children: ReactNode }) {
  return <div className="meetup-fact">
    <dt><Icon name={icon} /><span className={named ? "meta" : "sr-only"}>{name}</span></dt>
    {children}
  </div>;
}

/** When, where and who, in one card. `joinUrl` is set while the Meetup can be joined, and `busy` while that may have changed. */
export function MeetupFacts({ meetup, joinUrl, busy }: { meetup: MeetupDetail; joinUrl: string | undefined; busy: boolean }) {
  const now = useNow();
  const zone = localZone();
  const { day, hours } = meetupDayAndHours(meetup, zone, now);
  const countdown = meetup.status === "cancelled" ? undefined : formatCountdown(meetup.startAt, zone, now, 14);
  return <section className="panel meetup-info" aria-label="Meetup details">
    <dl className="meetup-facts">
      <Fact icon="clock" name="When"><dd>
        <time dateTime={meetup.startAt}><span className="item-title">{day}</span> <span className="meta">{hours}</span></time>
        {countdown && <span className="meta"> · {countdown}</span>}
      </dd></Fact>
      {meetup.location && <Fact icon="map-pin" name="Where"><dd className="item-title reading-text">{meetup.location}</dd></Fact>}
      {meetup.meetingUrl && <Fact icon="link" name="Meeting link" named>
        <dd className="reading-text">{meetup.meetingUrl}</dd>
        {joinUrl && <dd className="meetup-join">{busy ? <Button disabled>Join online</Button>
          : <Button asChild><a href={joinUrl} target="_blank" rel="noreferrer">Join online</a></Button>}</dd>}
      </Fact>}
      {meetup.arrivalNote && <Fact icon="compass" name="Arrival note" named><dd className="reading-text">{meetup.arrivalNote}</dd></Fact>}
      <Fact icon="user" name="Organizer" named={meetup.organizerDisplayName !== null}>
        <dd className="item-title">{meetup.organizerDisplayName ?? "Organizer unavailable"}</dd>
      </Fact>
    </dl>
  </section>;
}
