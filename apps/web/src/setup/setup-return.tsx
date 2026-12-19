import { Link, useRouterState } from "@tanstack/react-router";
import { useRef } from "react";
import { BackLink } from "@folkstead/ui/controls";
import "./setup-state";

/** The way back to the setup checklist that opened this page. It lives in the history entry, so it survives a reload and never reaches the URL. */
export function SetupReturn() {
  // The address changes before its page shows. Until then, keep what belongs to the page on screen, so nothing moves.
  const arrived = useRouterState({
    select: ({ location, matches }) => matches.at(-1)?.pathname === location.pathname ? location.state.setupReturn ?? null : undefined,
  });
  const shown = useRef<typeof arrived>();
  if (arrived !== undefined) shown.current = arrived;
  const from = shown.current;
  if (!from) return null;
  return <BackLink>{from.slug === null
    ? <Link to="/account/setup">Back to Account Setup</Link>
    : <Link to="/c/$slug/setup" params={{ slug: from.slug }}>Back to Community Setup</Link>}</BackLink>;
}
