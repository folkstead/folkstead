import { Link, useRouter, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useRef } from "react";
import type { PageBack } from "@folkstead/ui/page-title";
import { idSearch } from "#platform/web";
import "./setup-state";

/**
 * The first Meetup is proposed on Meetups' own form, which then opens the new Meetup. A proposal started from setup goes
 * back to setup instead, which reads the Meetup the server saved.
 */
export function useReturnAfterProposing() {
  const router = useRouter();
  useEffect(() => router.subscribe("onBeforeNavigate", ({ fromLocation, toLocation }) => {
    const slug = fromLocation?.state.setupReturn?.slug;
    if (!slug) return;
    const meetups = "/c/" + encodeURIComponent(slug) + "/meetups/";
    if (fromLocation.pathname !== meetups + "new" || !toLocation.pathname.startsWith(meetups)) return;
    // A saved proposal opens its Meetup. Meetups' other pages under this path are ways around the form.
    if (!idSearch(toLocation.pathname.slice(meetups.length))) return;
    void router.navigate({ to: "/c/$slug/setup", params: { slug }, replace: true });
  }), [router]);
}

/**
 * An older editor tab may still carry a setup return. Only honor it on the editor that can belong to that scope.
 * Community launches into account settings use the shell's membership-checked return held in memory.
 */
export function useSetupReturn(accountSettings: boolean): PageBack | undefined {
  // The address changes before its page shows. Until then, keep what belongs to the page on screen, so nothing moves. An
  // address with no page of its own never matches, so the end of the navigation settles it too.
  const arrived = useRouterState({
    select: ({ location, matches, status }) => {
      if (status !== "idle" && matches.at(-1)?.pathname.replace(/\/$/, "") !== location.pathname) return undefined;
      const origin = location.state.setupReturn;
      if (!origin) return null;
      if (origin.slug === null) {
        return ["/account/usual-times", "/account/notifications", "/account/sign-in"].includes(location.pathname) ? origin : null;
      }
      if (typeof origin.slug !== "string") return null;
      const base = "/c/" + encodeURIComponent(origin.slug);
      return location.pathname === base + "/profile" || location.pathname === base + "/meetups/new" ? origin : null;
    },
  });
  const shown = useRef<typeof arrived>();
  if (arrived !== undefined) shown.current = arrived;
  const opened = Boolean(shown.current);
  const slug = shown.current?.slug ?? null;
  return useMemo(() => {
    if (!opened) return undefined;
    if (accountSettings && slug !== null) return undefined;
    return slug === null
      ? { label: "Account Setup", link: <Link to="/account/setup" /> }
      : { label: "Community Setup", link: <Link to="/c/$slug/setup" params={{ slug }} /> };
  }, [accountSettings, opened, slug]);
}
