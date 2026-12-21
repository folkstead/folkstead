import { Link, useRouterState } from "@tanstack/react-router";
import { useMemo, useRef } from "react";
import type { PageBack } from "@folkstead/ui/page-title";
import "./setup-state";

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
      return typeof origin.slug === "string" && location.pathname === "/c/" + encodeURIComponent(origin.slug) + "/profile"
        ? origin : null;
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
