import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { celebrationMilestoneLabel } from "@folkstead/contracts/chat";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { Button, SectionHeading, SkeletonRows } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import type { IconName } from "@folkstead/ui/icons";
import type { CommunityActivityItem } from "#communities/contracts";
import { formatNearPosted, formatNearStart, localZone, NearTime, rememberCount, skeletonCount, useNow } from "#platform/web";
import type { HomeLoad } from "#platform/web";

const listName = "recent-activity";

/** The lines inside a row's link: what happened, a line about it, and its type with the time that matters for it. */
function Lines({ title, detail, label, children }: { title: string; detail?: string | null; label: string; children: ReactNode }) {
  return <>
    <span className="item-title">{title}</span>
    {detail && <span className="hint">{detail}</span>}
    <span className="meta">{label} · {children}</span>
  </>;
}

function Posted({ item, ...lines }: { item: CommunityActivityItem; title: string; detail?: string | null; label: string }) {
  return <Lines {...lines}><NearTime at={item.createdAt} format={formatNearPosted} /></Lines>;
}

function attendanceLine({ memberName, otherCount, startAt }: Extract<CommunityActivityItem, { kind: "attendance" }>, now: number) {
  const who = memberName + (otherCount === 0 ? "" : ` and ${otherCount} ${otherCount === 1 ? "other" : "others"}`);
  if (Date.parse(startAt) <= now) return who + " said yes";
  return who + (otherCount === 0 ? " is going" : " are going");
}

function ActivityLink({ item, slug }: { item: CommunityActivityItem; slug: string }) {
  const now = useNow();
  switch (item.kind) {
    case "announcement":
      return <Link to="/c/$slug/chat/announcements" params={{ slug }} search={{ message: item.messageId }}>
        <Posted item={item} title={item.authorName + " posted an announcement"} detail={item.excerpt} label="Announcement" />
      </Link>;
    case "member-joined":
      return <Link to="/c/$slug/members/$membershipId" params={{ slug, membershipId: item.memberId }}>
        <Posted item={item} title={item.memberName + " joined"} label="New member" />
      </Link>;
    case "celebration":
      return <Link to="/c/$slug/chat" params={{ slug }} search={{ message: item.messageId }}>
        <Posted item={item} title={"Congratulations, " + item.memberName + "!"} label="Celebration"
          detail={celebrationMilestoneLabel(item.milestone) + " since their " + item.fieldName} />
      </Link>;
    case "meetup":
      return <Link to="/c/$slug/meetups/$meetupId" params={{ slug, meetupId: item.meetupId }}>
        <Posted item={item} title={item.title} label="New meetup" />
      </Link>;
    case "quick-invite":
      return <Link to="/c/$slug/meetups/quick-invites/$inviteId" params={{ slug, inviteId: item.inviteId }}>
        <Lines title={item.title} detail={item.organizerName + " asked who’s free"} label="Quick invite"><NearTime at={item.startAt} format={formatNearStart} /></Lines>
      </Link>;
    case "activity-idea":
      return <Link to="/c/$slug/meetups/ideas/$ideaId" params={{ slug, ideaId: item.ideaId }}>
        <Posted item={item} title={item.title} detail={"Suggested by " + item.authorName} label="Activity idea" />
      </Link>;
    case "attendance":
      return <Link to="/c/$slug/meetups/$meetupId" params={{ slug, meetupId: item.meetupId }}>
        <Lines title={item.title} detail={attendanceLine(item, now)} label="Replies"><NearTime at={item.startAt} format={formatNearStart} /></Lines>
      </Link>;
  }
}

const grouping = {
  "member-joined": "new members",
  meetup: "new meetups",
  "quick-invite": "quick invites",
  "activity-idea": "activity ideas",
};
type GroupKind = keyof typeof grouping;
function canGroup(kind: CommunityActivityItem["kind"]): kind is GroupKind {
  return Object.hasOwn(grouping, kind);
}

function activityGroups(items: readonly CommunityActivityItem[]) {
  const day = new Intl.DateTimeFormat("en", { timeZone: localZone(), year: "numeric", month: "numeric", day: "numeric" });
  const groups: { first: CommunityActivityItem; items: CommunityActivityItem[] }[] = [];
  for (const item of items) {
    const previous = groups.at(-1);
    if (previous && canGroup(item.kind) && previous.first.kind === item.kind &&
      day.format(Date.parse(previous.first.createdAt)) === day.format(Date.parse(item.createdAt))) {
      previous.items.push(item);
    } else {
      groups.push({ first: item, items: [item] });
    }
  }
  return groups;
}

const activityIcons: Record<CommunityActivityItem["kind"], IconName> = {
  "member-joined": "users", meetup: "calendar", "quick-invite": "calendar", "activity-idea": "sparkles",
  announcement: "chat", celebration: "sparkles", attendance: "check",
};

/** Home's Recent Activity: what happened lately across the community, newest first. It follows the member's own priorities. */
export function RecentActivity({ community, load }: { community: Community; load: HomeLoad<readonly CommunityActivityItem[]> }) {
  const { id, slug } = community;
  const [expanded, setExpanded] = useState(false);
  const expansionTarget = useRef<string>();
  const list = useRef<HTMLUListElement>(null);
  const groups = load.status === "ready" ? activityGroups(load.data) : [];
  const preview = groups.slice(0, 4);
  const hasMore = groups.length > 4 || preview.some(({ items }) => items.length > 1);
  useEffect(() => {
    if (!expanded || !expansionTarget.current) return;
    Array.from(list.current?.children ?? []).find((row) => row.getAttribute("data-activity") === expansionTarget.current)
      ?.querySelector("a")?.focus();
    expansionTarget.current = undefined;
  }, [expanded]);
  const count = load.status === "ready" ? load.data.length : undefined;
  useEffect(() => {
    if (count !== undefined) rememberCount(listName, id, count);
  }, [count, id]);
  const meetups = hasFeature(community, "meetups");
  const chat = hasFeature(community, "chat");
  // Only Meetups and Chat have activity to show.
  if ((!meetups && !chat) || count === 0) return null;
  return (
    <section className="panel stack-tight" aria-labelledby="community-home-activity">
      <SectionHeading link={hasMore && !expanded ? <Button variant="quiet" onClick={() => {
        expansionTarget.current = preview.find(({ items }) => items.length > 1)?.items[1]?.key ?? groups[4]?.first.key;
        setExpanded(true);
      }}>See all</Button> : undefined}><h2 id="community-home-activity">Recent Activity</h2></SectionHeading>
      {load.status === "loading" && <SkeletonRows label="Loading recent activity" count={skeletonCount(listName, id)} />}
      {load.status === "error" && <p className="hint">Unavailable.</p>}
      {load.status === "ready" && <ul className="item-rows home-activity-rows" ref={list}>{expanded
          ? load.data.map((item) => <li key={item.key} data-activity={item.key}>
            <Icon name={activityIcons[item.kind]} /><ActivityLink item={item} slug={slug} />
          </li>)
          : preview.map(({ first, items }) => <li key={first.key}>
            <Icon name={activityIcons[first.kind]} />
            {items.length > 1 && canGroup(first.kind) ? <button type="button" onClick={() => {
              expansionTarget.current = items[1]?.key;
              setExpanded(true);
            }}>
              <Lines title={`${items.length} ${grouping[first.kind]}`} label={first.kind === "quick-invite" ? "Next starts" : "Recent activity"}
                detail={items.slice(0, 3).map((item) => "title" in item ? item.title : "memberName" in item ? item.memberName : "").join(", ")}>
                {first.kind === "quick-invite" ? <NearTime at={first.startAt} format={formatNearStart} />
                  : <NearTime at={first.createdAt} format={formatNearPosted} />}
              </Lines>
            </button> : <ActivityLink item={first} slug={slug} />}
          </li>)}</ul>}
    </section>
  );
}
