import { useEffect, useId, useState } from "react";
import type { DailyRoundupNotice } from "@folkstead/contracts/daily-roundup";
import { Button, ChevronIcon, Chip } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { knowsTimeZone, localZone, timeZoneCity, usableTimeZone } from "#platform/web";
import { clientLink } from "./chat-links";
import "./daily-roundup.css";

export function DailyRoundupCard({ id, roundup, postedAt, slug, navigate }: {
  id: string; roundup: DailyRoundupNotice; postedAt: string; slug: string; navigate: ((url: string) => void) | undefined;
}) {
  const titleId = useId();
  const end = Date.parse(roundup.endsAt);
  const [now, setNow] = useState(Date.now);
  const next = Math.min(...[end, ...roundup.quickInvites.map(({ startAt }) => Date.parse(startAt))].filter((at) => at > now));
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(1, next - Date.now()));
    return () => clearTimeout(timer);
  }, [next]);
  const past = now >= end;
  const meetups = "/c/" + encodeURIComponent(slug) + "/meetups";
  const follow = clientLink(navigate);
  const saved = usableTimeZone(roundup.timeZone);
  const known = knowsTimeZone(saved);
  // In the device's zone a time can fall on another day than the card's, so it names its own.
  const time = new Intl.DateTimeFormat(undefined, known ? { timeStyle: "short", timeZone: saved }
    : { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: localZone() });
  const date = new Intl.DateTimeFormat(undefined, {
    timeZone: "UTC", weekday: "long", month: "long", day: "numeric",
  }).format(new Date(roundup.date));
  return <article className="chat-scheduled-card daily-roundup-card" id={"message-" + id} aria-labelledby={titleId}>
    <header className="stack-tight">
      <div className="daily-roundup-heading">
        <span className="eyebrow" id={titleId}><Icon name="sunrise" size={16} /> Daily roundup</span>
        <time className="meta" dateTime={postedAt}>{time.format(new Date(postedAt))}</time>
      </div>
      <h2>{date}</h2>
      <p className="hint">{past ? "Plans at the end of the day." : "This list updates as today’s plans change."}</p>
      {!known && <p className="hint">
        This browser can’t work out times in {timeZoneCity(roundup.timeZone)}. These times are in {timeZoneCity(localZone())} time.
      </p>}
    </header>
    {roundup.meetups.length ? <ul className="daily-roundup-agenda" aria-label="Meetups">
      {roundup.meetups.map(({ id: meetupId, startAt, status, title, location }) => <li key={meetupId}>
        <a href={meetups + "/" + encodeURIComponent(meetupId)} onClick={follow}>
          <time className="meta" dateTime={startAt}>{time.format(new Date(startAt))}</time>
          <span className="daily-roundup-agenda-details">
            <Chip tone={status === "confirmed" ? "success" : undefined}>{status === "confirmed" ? "Confirmed" : "Proposed"}</Chip>
            <span className="item-title">{title}</span>
            <span className="hint">{location}</span>
          </span>
          <ChevronIcon />
        </a>
      </li>)}
    </ul> : <div className="daily-roundup-section stack-tight">
      <p><strong>{past ? "No meetups were planned" : "No meetups planned today"}</strong></p>
      {!past && <div><Button asChild><a href={meetups + "/new"} onClick={follow}>Propose a meetup</a></Button></div>}
    </div>}
    {roundup.quickInvites.length > 0 && <section className="daily-roundup-section stack-tight">
      <h3>Quick Invites</h3>
      <ul className="daily-roundup-agenda">
        {roundup.quickInvites.map(({ id: inviteId, title, startAt, mode, place, address }) => {
          const active = !past && now < Date.parse(startAt);
          const location = mode === "online" ? "Online" : [place, address].filter(Boolean).join(" · ");
          return <li key={inviteId}>
            <a href={meetups + "/quick-invites/" + encodeURIComponent(inviteId)} onClick={follow}>
              <time className="meta" dateTime={startAt}>{time.format(new Date(startAt))}</time>
              <span className="daily-roundup-agenda-details">
                <span className="item-title">{title}</span>
                {active && location && <span className="hint">{location}</span>}
              </span>
              <ChevronIcon />
            </a>
          </li>;
        })}
      </ul>
    </section>}
    {roundup.idea && <section className="daily-roundup-section stack-tight">
      <h3>Activity Idea</h3>
      <a href={meetups + "/ideas/" + encodeURIComponent(roundup.idea.id)} onClick={follow}>{roundup.idea.title}</a>
    </section>}
  </article>;
}
