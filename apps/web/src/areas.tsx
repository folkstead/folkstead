import { useEffect } from "react";
import type { ComponentType } from "react";
import { areaIds, communityAreas, enabledAreas } from "@folkstead/contracts/areas";
import type { AreaCommunity, AreaId, ResolvedArea } from "@folkstead/contracts/areas";
import type { IconName } from "@folkstead/ui/icons";
import { chatSearch, chatSearchQuery, idSearch } from "#platform/web";
import type { AreaFrame, AreaHome, OnDemand } from "#platform/web";
import { chatFrame, chatHome, chatPages, listenForChatSoundUnlock } from "#chat/web/shell";
import { adminPages } from "#community-admin/web/shell";
import { discussionsHome, discussionsPages } from "#discussions/web/shell";
import { MeetupsAccountWork, meetupsHome, meetupsPages } from "#meetups/web/shell";
import { membersPages } from "#members/web/shell";
import { profilePages, requiredProfileCard } from "#profile-dates/web/shell";

/*
 * What the web app attaches to each area of `@folkstead/contracts/areas`, by id: the tab's route and phone icon, the
 * pages to download when a tab is pointed at, the unread watcher and work that run while a community is open, work for
 * the signed-in account, the Home cards, and the paths sign-in may return to. The app composes features, so this is the
 * one place that names them for these jobs. The frame, Home, the shell, and the router read this list and name no area.
 *
 * An area's pages, frame parts, and Home cards are downloaded on demand, and only for a community where the area is on.
 * The tab, the sign-in paths, and the account work are small and stay in the first download. Home's required-profile
 * card is core and downloads with the cards for every community.
 */

/** The route each tab leads to. Typed so a tab's `Link` and the switcher's destination are checked against the route tree. */
export type TabRoute = "/c/$slug/home" | "/c/$slug/meetups" | "/c/$slug/chat" | "/c/$slug/conversations"
  | "/c/$slug/members" | "/c/$slug/profile" | "/c/$slug/admin";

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
  /** Starts downloading the area's pages. The frame calls it when a tab is pointed at, focused or touched. */
  preload?: () => void;
  /** The unread watcher and the work for an open community. Downloaded by the frame only while the area is on. */
  frame?: OnDemand<AreaFrame>;
  /** The Home cards. `data` is known before any download: Home must make its request. Downloaded only while the area is on. */
  home?: { data: boolean; cards: OnDemand<AreaHome> };
  /** Mounted by the shell for the signed-in account; `email` is undefined until the session is verified. */
  AccountWork?: ComponentType<{ account: string | undefined }>;
  signIn?: readonly SignInReturn[];
}

/** Starts a download for a pointer or focus on a tab. A failure is left to the page, which offers a retry when opened. */
const preload = (part: OnDemand<unknown>) => () => {
  part.load().catch(() => undefined);
};

function ChatAccountWork() {
  useEffect(listenForChatSoundUnlock, []);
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
    preload: preload(meetupsPages),
    AccountWork: MeetupsAccountWork,
    home: { data: true, cards: meetupsHome },
    signIn: meetupsReturn,
  },
  chat: {
    tab: { to: "/c/$slug/chat", icon: "chat" },
    preload: preload(chatPages),
    frame: chatFrame,
    AccountWork: ChatAccountWork,
    home: { data: true, cards: chatHome },
    signIn: chatReturn,
  },
  discussions: {
    tab: { to: "/c/$slug/conversations", icon: "list" },
    preload: preload(discussionsPages),
    home: { data: false, cards: discussionsHome },
    signIn: pages("conversations(?:/[\\w-]+)?"),
  },
  members: { tab: { to: "/c/$slug/members", icon: "users" }, preload: preload(membersPages), signIn: pages("members(?:/[\\w-]+)?") },
  profile: { tab: { to: "/c/$slug/profile", icon: "user" }, preload: preload(profilePages), signIn: pages("profile", "settings/profile-dates") },
  admin: { tab: { to: "/c/$slug/admin", icon: "shield" }, preload: preload(adminPages), signIn: adminReturn },
};

/** Every area's return destinations, whatever any community has switched off. */
export const areaSignInReturns: readonly SignInReturn[] = Object.values(areaWeb).flatMap((area) => area.signIn ?? []);

/** Work the shell runs for the signed-in account, from every area. It does not follow any one community's switch. */
export const accountWork = areaIds.flatMap((id) => {
  const Work = areaWeb[id].AccountWork;
  return Work === undefined ? [] : [{ id, Work }];
});

/** The Home cards of the community's enabled areas that have cards there, in area order. */
export function homeParts(community: AreaCommunity, areas: readonly ResolvedArea[] = communityAreas) {
  return enabledAreas(community, areas).flatMap(({ id, contributes }) => {
    const home = areaWeb[id].home;
    return home !== undefined && (contributes.homeCards?.length ?? 0) > 0 ? [{ id, ...home }] : [];
  });
}

/** Everything Home downloads for the community: its own required-profile card, which is core and follows no switch, then the enabled areas' cards. */
export function homeDownloads(community: AreaCommunity, areas: readonly ResolvedArea[] = communityAreas): readonly { key: string; part: OnDemand<unknown> }[] {
  return [{ key: "required-profile", part: requiredProfileCard }, ...homeParts(community, areas).map(({ id, cards }) => ({ key: id, part: cards }))];
}

/**
 * Starts downloading what the frame and Home draw for the community's enabled areas, once the community is known, so
 * they are on their way while its page loads. A failure is left to the frame and Home, which try again.
 */
export function startAreaParts(community: AreaCommunity) {
  for (const { id } of enabledAreas(community)) {
    areaWeb[id].frame?.load().catch(() => undefined);
  }
  for (const { part } of homeDownloads(community)) part.load().catch(() => undefined);
}
