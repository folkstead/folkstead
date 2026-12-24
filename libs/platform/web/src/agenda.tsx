import { useId } from "react";
import type { ReactNode } from "react";
import type { Community } from "@folkstead/contracts/community";
import type { MeetupListSummary } from "@folkstead/contracts/meetup";
import { ChevronIcon, Chip, Skeleton, SkeletonRegion } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { drawLink } from "@folkstead/ui/page-title";
import type { BareLink } from "@folkstead/ui/page-title";
import { CommunityMark, communityLogo } from "./community-mark";
import { groupByDay } from "./day-groups";
import { daysFromToday, formatCountdown, formatFullTime } from "./near-time";
import { localZone } from "./time-zone";
import { useNow } from "./use-now";

/** One event in an agenda. Interactive controls are siblings of the detail link. */
export interface AgendaRow {
  id: string;
  startAt: string;
  title: string;
  /** Where the row goes, without words: `<Link to="..." params={...} />`. */
  link: BareLink;
  /** Names the community, with its mark, where rows come from several. */
  community?: Pick<Community, "id" | "name" | "theme" | "hasLogo" | "logoVersion">;
  /** The supporting line inside one community, such as how to join and who organizes it. */
  detail?: ReactNode;
  /** One status at the end: a `ReplyChip`, or a `Chip` for something else. */
  chip?: ReactNode;
  /** An interactive status next to the link. */
  chipAction?: ReactNode;
  /** A sibling of the detail link, outside its hit area. */
  actions?: ReactNode;
}

/** The time as the viewer writes it, with a separately styled day period when the locale uses one. */
function ClockTime({ at, zone }: { at: string; zone: string }) {
  const parts = new Intl.DateTimeFormat(undefined, { timeZone: zone, hour: "numeric", minute: "2-digit" }).formatToParts(Date.parse(at));
  return (
    <time className="agenda-time" dateTime={at} title={formatFullTime(at, zone)}>
      {parts.map(({ type, value }, index) => type === "dayPeriod" ? <small key={index}>{value}</small> : value)}
    </time>
  );
}

/** The day over the time, for a row with no day heading: "Today", a short weekday through 6 days ahead, then "Dec 28", with the year only when it differs. */
function DayAndTime({ at, zone, now }: { at: string; zone: string; now: number }) {
  const start = Date.parse(at);
  const { days, sameYear } = daysFromToday(start, zone, now);
  const day = days === 0 ? "Today" : new Intl.DateTimeFormat(undefined, {
    timeZone: zone, ...(days > 0 && days <= 6 ? { weekday: "short" } : { month: "short", day: "numeric", ...(!sameYear && { year: "numeric" }) }),
  }).format(start);
  return (
    <time className="agenda-time" dateTime={at} title={formatFullTime(at, zone)}>
      {day} <small>{new Intl.DateTimeFormat(undefined, { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(start)}</small>
    </time>
  );
}

function AgendaItem({ row: { title, link, community, detail, chip, chipAction, actions }, time }: { row: AgendaRow; time: ReactNode }) {
  return (
    <li className={chipAction ? "agenda-interactive" : undefined}>{drawLink(link, {}, <>
      {time}
      <span className="agenda-body">
        <span className="item-title">{title}</span>
        {community ? <span className="agenda-support">
          <span className="community-mark" data-theme={community.theme}><CommunityMark name={community.name} logo={communityLogo(community)} /></span>
          <span className="agenda-community">{community.name}</span>
        </span> : detail && <span className="agenda-support">{detail}</span>}
      </span>
      {chip}
    </>)}{chipAction && <div className="agenda-chip-action">{chipAction}</div>}{actions}</li>
  );
}

/**
 * Events in the order given, grouped under a heading for each day in the viewer's zone. Each row has a time gutter, a title,
 * one supporting line, and at most one chip. Rows never have a date tile, because the heading gives the date.
 */
export function Agenda({ rows, headingLevel = 3, fullDates = false }: { rows: readonly AgendaRow[]; headingLevel?: 3 | 4; fullDates?: boolean }) {
  const id = useId();
  const zone = localZone();
  const now = useNow();
  const Heading = headingLevel === 3 ? "h3" : "h4";
  const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: zone });
  const fullDate = fullDates ? new Intl.DateTimeFormat(undefined, { timeZone: zone, month: "short", day: "numeric", year: "numeric" }) : undefined;
  return (
    <div className="agenda">
      {groupByDay([...rows], zone, now).map(({ heading, date, rows: day }, index) => {
        const countdown = day[0] && formatCountdown(day[0].startAt, zone, now);
        return (
          <div className="agenda-day" key={day[0] && dayKey.format(Date.parse(day[0].startAt))}>
              <Heading id={`${id}-${index}`}>{heading} <small>{fullDate && day[0] ? fullDate.format(Date.parse(day[0].startAt)) : date}
                {countdown && ` \u00b7 ${countdown}`}</small></Heading>
            <ul className="panel item-rows agenda-rows" aria-labelledby={`${id}-${index}`}>
              {day.map((row) => <AgendaItem key={row.id} row={row} time={<ClockTime at={row.startAt} zone={zone} />} />)}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

/** The first rows of an agenda, inside a surface of their own such as the feature surface. With no day headings, each row's gutter names its day. */
export function AgendaPreview({ rows, label }: { rows: readonly AgendaRow[]; label: string }) {
  const zone = localZone();
  const now = useNow();
  return (
    <ul className="item-rows agenda-rows agenda-preview" aria-label={label}>
      {rows.map((row) => <AgendaItem key={row.id} row={row} time={<DayAndTime at={row.startAt} zone={zone} now={now} />} />)}
    </ul>
  );
}

/** Rows of an agenda that is loading, two to a day, from the same parts as the real ones. */
export function AgendaSkeleton({ label, count }: { label: string; count: number }) {
  const days = Array.from({ length: Math.ceil(Math.max(1, count) / 2) }, (_, day) => Math.min(2, Math.max(1, count) - day * 2));
  return (
    <SkeletonRegion label={label} className="agenda">
      {days.map((rows, day) => (
        <div className="agenda-day" key={day} aria-hidden="true">
          <p className="agenda-heading"><Skeleton shape="inline" width="8em" /></p>
          <ul className="panel item-rows agenda-rows">
            {Array.from({ length: rows }, (_, index) => (
              <li key={index}><a>
                <span className="agenda-time"><Skeleton shape="inline" width="2.5em" /><small><Skeleton shape="inline" width="1.5em" /></small></span>
                <span className="agenda-body">
                  <span className="item-title"><Skeleton shape="inline" width={index % 2 ? "55%" : "70%"} /></span>
                  <span className="agenda-support"><Skeleton shape="inline" width={index % 2 ? "35%" : "45%"} /></span>
                </span>
              </a></li>
            ))}
          </ul>
        </div>
      ))}
    </SkeletonRegion>
  );
}

/** What a member's row says about their reply: it is still needed, they organize the Meetup, or their answer. */
export type ReplyState = "needed" | "organizing" | NonNullable<MeetupListSummary["ownAnswer"]>;

const replyWords: Record<ReplyState, string> = { needed: "Reply", organizing: "Organizing", yes: "Going", maybe: "Maybe", no: "Can\u2019t go" };

export function replyStateLabel(state: ReplyState) {
  return replyWords[state];
}

export function ReplyChip({ state }: { state: ReplyState }) {
  return (
    <Chip tone={state === "needed" ? "accent" : state === "yes" ? "success" : undefined}>
      {state === "yes" && <Icon name="check" size={12} />}{replyStateLabel(state)}{state === "needed" && <ChevronIcon />}
    </Chip>
  );
}
