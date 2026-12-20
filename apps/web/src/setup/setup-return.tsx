import { Link, useRouterState } from "@tanstack/react-router";
import { useMemo, useRef } from "react";
import type { PageBack } from "@folkstead/ui/page-title";
import "./setup-state";

/**
 * The way back to the setup checklist that opened this page, in place of the page's own parent. It lives in the history entry,
 * so it survives a reload and never reaches the URL.
 */
export function useSetupReturn(accountSettings: boolean): PageBack | undefined {
  // The address changes before its page shows. Until then, keep what belongs to the page on screen, so nothing moves. An
  // address with no page of its own never matches, so the end of the navigation settles it too.
  const arrived = useRouterState({
    select: ({ location, matches, status }) => status === "idle" || matches.at(-1)?.pathname.replace(/\/$/, "") === location.pathname
      ? location.state.setupReturn ?? null : undefined,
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
