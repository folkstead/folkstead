import { Link, useRouterState } from "@tanstack/react-router";
import type { ParsedLocation } from "@tanstack/react-router";
import { useMemo } from "react";
import { communityViewSchema } from "@folkstead/contracts/community";
import type { CommunityView } from "@folkstead/contracts/community";
import type { PageBack, PageTitleStore } from "@folkstead/ui/page-title";
import { api, communityPath, useLoad } from "#platform/web";

interface Origin {
  location: ParsedLocation;
  communityId: string;
  slug: string;
  title: string;
}

const checkingReturn: PageBack = { label: "Your Communities", disabled: true, onSelect: () => undefined };

export function useAccountSettingsReturn(accountId: string | undefined, community: CommunityView | undefined, titles: PageTitleStore) {
  // History carries a key only. Paths, search and labels come from the verified community on screen and
  // are discarded on reload, account change or sign-out.
  const origins = useMemo(() => new Map<string, Origin>(), [accountId]);
  const location = useRouterState({ select: ({ resolvedLocation, location }) => resolvedLocation ?? location });
  const settings = location.pathname === "/account/notifications" || location.pathname === "/account/usual-times" || location.pathname === "/account/details";
  const key = location.state.accountSettingsOrigin;
  const origin = settings && typeof key === "string" ? origins.get(key) : undefined;
  const membership = useLoad(async (signal) => {
    if (!origin) return false;
    const current = await api(communityPath(origin.slug), communityViewSchema, { signal, cache: "no-store" });
    return current.id === origin.communityId && current.slug === origin.slug;
  }, { key: origin ? location.state.__TSR_key ?? location.href : "", enabled: origin !== undefined, refreshOnFocus: true });
  const launch = useMemo(() => {
    const key = location.state.__TSR_key;
    if (!accountId || !community || !key || !location.pathname.startsWith("/c/" + community.slug + "/")) return undefined;
    return {
      key,
      remember: () => origins.set(key, { location, communityId: community.id, slug: community.slug, title: titles.get()?.title ?? community.name }),
    };
  }, [accountId, community, location, origins, titles]);
  const verified = membership.state.status === "ready" && membership.state.data;
  const checking = origin !== undefined && membership.state.status === "loading";
  const back = useMemo(() => origin && verified ? {
    label: origin.title,
    link: <Link to={origin.location.pathname} search={() => origin.location.search} hash={origin.location.hash}
      state={{ returningToCommunity: true }} />,
  } : undefined, [verified, origin]);

  return { launch, back: checking ? checkingReturn : back, settings };
}
