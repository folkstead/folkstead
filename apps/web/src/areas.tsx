import { useEffect, useMemo } from "react";
import type { ComponentType } from "react";
import type { z } from "zod";
import { areaIds } from "@folkstead/contracts/areas";
import type { AreaId } from "@folkstead/contracts/areas";
import type { Community } from "@folkstead/contracts/community";
import { meetupPrioritiesSchema } from "@folkstead/contracts/meetup";
import type { IconName } from "@folkstead/ui/icons";
import { chatUnreadSummarySchema } from "#chat/contracts";
import type { CommunityHome } from "#communities/contracts";
import { chatSearch, chatSearchQuery, idSearch } from "#platform/web";
import type { HomeCardProps, HomeLoad } from "#platform/web";
import { UnreadFeeds, listenForChatSoundUnlock, useChatNavUnread, useChatSounds } from "#chat/web";
import { DiscussionsLink } from "#discussions/web";
import { MeetupUpdatesCard, NeedsYourReplyCard, NextMeetupCard, useCalendarSyncOnOpen } from "#meetups/web";

/*
 * What the web app attaches to each area of `@folkstead/contracts/areas`, by id: the tab's route and phone icon, the
 * unread watcher, work that runs while a community is open and for the signed-in account, the Home card components, and
 * the paths sign-in may return to. The app composes features, so this is the one place that names them for these jobs.
 * The frame, Home, the shell, and the router read this list and name no area.
 */

/** The route each tab leads to. Typed so a tab's `Link` and the switcher's destination are checked against the route tree. */
export type TabRoute = "/c/$slug/home" | "/c/$slug/meetups" | "/c/$slug/chat" | "/c/$slug/conversations"
  | "/c/$slug/members" | "/c/$slug/profile" | "/c/$slug/admin";

export interface UnreadWatcherProps {
  communityId: string;
  pathname: string;
  /** Reports the area's current count. The frame shows it on the area's tab, and the watcher resets it to zero when it unmounts. */
  onCount: (count: number) => void;
}

/** One entry of Home's response, as the page reads it before an area parses its own. */
export type HomeEntry = CommunityHome["areas"][number];

/** What Home gives a card by id: the whole response, from which the card's area picks its own entry. */
export interface HomeCardRender extends Omit<HomeCardProps<never>, "load"> {
  area: AreaId;
  id: string;
  load: HomeLoad<readonly HomeEntry[]>;
}

export interface AreaHome {
  /** The ids of the cards the area draws. */
  ids: readonly string[];
  /** True when the cards read an entry of Home's response, so Home must make its request. */
  data: boolean;
  /** Draws the card with this id. */
  Card: ComponentType<HomeCardRender>;
}

/**
 * Pairs an area's schema for its entry of Home's response with typed card components. Each card receives its own parsed
 * data. An entry that is missing, or does not parse, is that area's error state.
 */
function dataCards<Data>(schema: z.ZodType<Data>, cards: Readonly<Record<string, ComponentType<HomeCardProps<Data>>>>): AreaHome {
  function Card({ area, id, load, ...props }: HomeCardRender) {
    const entry = load.status === "ready" ? load.data.find((item) => item.id === area)?.data : undefined;
    const parsed = useMemo(() => schema.safeParse(entry), [entry]);
    const Component = cards[id];
    if (Component === undefined) return null;
    const own: HomeLoad<Data> = load.status !== "ready" ? load : parsed.success ? { status: "ready", data: parsed.data } : { status: "error", retrying: false };
    return <Component {...props} load={own} />;
  }
  return { ids: Object.keys(cards), data: true, Card };
}

/** Cards that need nothing from Home's response. */
function plainCards(cards: Readonly<Record<string, ComponentType<{ community: Community }>>>): AreaHome {
  function Card({ id, community }: HomeCardRender) {
    const Component = cards[id];
    return Component === undefined ? null : <Component community={community} />;
  }
  return { ids: Object.keys(cards), data: false, Card };
}

/**
 * A destination sign-in may return to, and the query it keeps. Nobody is signed in when this is read, so it cannot follow
 * a community's switches: an area that is off shows the unavailable page after sign-in.
 */
export interface SignInReturn {
  /** True when the whole destination (path, then query) is one of this area's pages and well formed. */
  accepts(destination: string): boolean;
  /** The query to keep when the session expires on `pathname`: `"?..."`, or empty when this page keeps none. */
  keepQuery?(pathname: string, query: URLSearchParams): string;
}

export interface AreaWeb {
  tab: {
    to: TabRoute;
    /** The link is active only on its own page, not on the pages beneath it. */
    exact?: true;
    /** Shown in the phone bar. An area without one shows its label alone. */
    icon?: IconName;
  };
  /** Mounted by the frame only while the area is on. */
  Unread?: ComponentType<UnreadWatcherProps>;
  /** Mounted by the frame only while the area is on and its community is open. */
  Work?: ComponentType<{ community: Community }>;
  /** Mounted by the shell for the signed-in account; `email` is undefined until the session is verified. */
  AccountWork?: ComponentType<{ email: string | undefined }>;
  home?: AreaHome;
  signIn?: readonly SignInReturn[];
}

function ChatUnread({ communityId, pathname, onCount }: UnreadWatcherProps) {
  const count = useChatNavUnread(communityId, pathname);
  useEffect(() => {
    onCount(count);
  }, [count, onCount]);
  useEffect(() => () => {
    onCount(0);
  }, [onCount]);
  return null;
}

function ChatWork({ community }: { community: Community }) {
  useChatSounds(community.id);
  return null;
}

function ChatAccountWork() {
  useEffect(listenForChatSoundUnlock, []);
  return null;
}

function MeetupsAccountWork({ email }: { email: string | undefined }) {
  useCalendarSyncOnOpen(email);
  return null;
}

const slugPath = String.raw`\/c\/[\w-]+`;

const chatReturn: readonly SignInReturn[] = [
  {
    accepts(destination) {
      const feed = new RegExp(`^${slugPath}/chat(?:/announcements)?(?:\\?message=([a-fA-F\\d-]+))?$`).exec(destination);
      if (feed) return feed[1] === undefined || chatSearch({ message: feed[1] }).message !== undefined;
      const direct = new RegExp(`^${slugPath}/chat/messages(?:/(new)|/([\\w-]+)(?:\\?message=([a-fA-F\\d-]+))?)?$`).exec(destination);
      if (direct) {
        const [, isNew, conversation, message] = direct;
        if (!conversation) return true;
        return idSearch(conversation) && (message === undefined || chatSearch({ message }).message !== undefined) && !isNew;
      }
      return new RegExp(`^${slugPath}/chat/(?:search|reports/mine)$`).test(destination)
        || (new RegExp(`^${slugPath}/chat/search\\?q=[^&#]+$`).test(destination)
          && chatSearchQuery({ q: new URLSearchParams(destination.slice(destination.indexOf("?") + 1)).get("q") }).q !== undefined);
    },
    keepQuery(pathname, query) {
      if (new RegExp(`^${slugPath}/chat(?:/announcements|/messages/[\\w-]+)?$`).test(pathname)) {
        const { message } = chatSearch({ message: query.get("message") });
        return message ? "?message=" + message : "";
      }
      if (new RegExp(`^${slugPath}/chat/search$`).test(pathname)) {
        const { q } = chatSearchQuery({ q: query.get("q") });
        return q ? "?q=" + encodeURIComponent(q) : "";
      }
      return "";
    },
  },
];

const meetupsReturn: readonly SignInReturn[] = [
  {
    accepts(destination) {
      const again = new RegExp(`^${slugPath}/meetups/new\\?from=([\\w-]+)$`).exec(destination);
      if (again && idSearch(again[1])) return true;
      const ballot = new RegExp(`^${slugPath}/meetups/ballots/([\\w-]+)$`).exec(destination);
      if (ballot) return idSearch(ballot[1]);
      return new RegExp(`^${slugPath}/meetups(?:/(?:new|[\\w-]+(?:/edit)?)|\\?view=(?:upcoming|past))?$`).test(destination);
    },
    keepQuery(pathname, query) {
      if (new RegExp(`^${slugPath}/meetups$`).test(pathname)) {
        const view = query.get("view");
        return view === "upcoming" || view === "past" ? "?view=" + view : "";
      }
      if (new RegExp(`^${slugPath}/meetups/new$`).test(pathname)) {
        const from = query.get("from");
        return from && idSearch(from) ? "?from=" + from : "";
      }
      return "";
    },
  },
];

const pages = (...paths: readonly string[]): readonly SignInReturn[] => [{ accepts: (destination) => paths.some((path) => new RegExp(`^${slugPath}/${path}$`).test(destination)) }];

const adminReturn: readonly SignInReturn[] = [
  ...pages(
    "admin(?:/(?:community-details|appearance|features(?:/[\\w-]+)?|navigation|automatic-posts|privacy-and-access|members-and-invitations|profile-fields))?",
    "admin/reports",
  ),
  { accepts: (destination) => {
    const report = new RegExp(`^${slugPath}/admin/reports/([\\w-]+)$`).exec(destination);
    return report !== null && idSearch(report[1]);
  } },
];

export const areaWeb: Readonly<Record<AreaId, AreaWeb>> = {
  home: { tab: { to: "/c/$slug/home", exact: true, icon: "home" } },
  meetups: {
    tab: { to: "/c/$slug/meetups", icon: "calendar" },
    AccountWork: MeetupsAccountWork,
    home: dataCards(meetupPrioritiesSchema, { "next-meetup": NextMeetupCard, "meetup-updates": MeetupUpdatesCard, "needs-your-reply": NeedsYourReplyCard }),
    signIn: meetupsReturn,
  },
  chat: {
    tab: { to: "/c/$slug/chat", icon: "chat" },
    Unread: ChatUnread,
    Work: ChatWork,
    AccountWork: ChatAccountWork,
    home: dataCards(chatUnreadSummarySchema, { "unread-feeds": UnreadFeeds }),
    signIn: chatReturn,
  },
  discussions: {
    tab: { to: "/c/$slug/conversations", icon: "list" },
    home: plainCards({ "discussions-link": DiscussionsLink }),
    signIn: pages("conversations(?:/[\\w-]+)?"),
  },
  members: { tab: { to: "/c/$slug/members", icon: "users" }, signIn: pages("members(?:/[\\w-]+)?") },
  profile: { tab: { to: "/c/$slug/profile", icon: "user" }, signIn: pages("profile", "settings/profile-dates") },
  admin: { tab: { to: "/c/$slug/admin", icon: "shield" }, signIn: adminReturn },
};

/** Every area's return destinations, whatever any community has switched off. */
export const areaSignInReturns: readonly SignInReturn[] = Object.values(areaWeb).flatMap((area) => area.signIn ?? []);

/** Work the shell runs for the signed-in account, from every area. It does not follow any one community's switch. */
export const accountWork = areaIds.flatMap((id) => {
  const Work = areaWeb[id].AccountWork;
  return Work === undefined ? [] : [{ id, Work }];
});
