import { Link, useRouter } from "@tanstack/react-router";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { createContext, useContext } from "react";
import { Button, PageHeader } from "@folkstead/ui/controls";
import { PageReturnContext } from "@folkstead/ui/page-title";
import type { PageAncestor } from "@folkstead/ui/page-title";

/**
 * True when the browser could not fetch a part of the app that downloads on demand. The messages are the ones Chrome,
 * Firefox, and Safari give, the same that TanStack Router's own lazy routes check.
 */
function failedDownload(error: unknown): error is Error {
  return error instanceof Error && ["Failed to fetch dynamically imported module", "error loading dynamically imported module", "Importing a module script failed"]
    .some((start) => error.message.startsWith(start));
}

/**
 * Where a failed or unavailable page leads. The community frame provides Home once its community has loaded, so a page that
 * could not load still names nothing that was there.
 */
export const WayOutContext = createContext<PageAncestor>({ label: "Your Communities", link: <Link to="/communities" /> });

/** The page shown for an address that is gone, off, or not the member's to see. It never says which. */
export function PageUnavailable() {
  return <FailureHeader title="This page is unavailable.">It may have been removed, or you may not have access to it.</FailureHeader>;
}

/** Offers only the way out, never the parent or the setup checklist of the page that is not shown. */
function FailureHeader({ title, children }: { title: string; children: string }) {
  return <PageReturnContext.Provider value={undefined}>
    <PageHeader plain title={title} back={useContext(WayOutContext)} ancestors={[]}>{children}</PageHeader>
  </PageReturnContext.Provider>;
}

/** Downloads that failed and were tried again in place, for as long as this page stays open. */
const retried = new Set<string>();

/**
 * The page shown when a route cannot load. "Try again" loads it again in place. When the same download has already
 * failed after a retry while the device is online, a new release has most likely removed the old file, and only
 * reloading the page fetches the current one. Offline it always tries again in place.
 */
export function RouteFailure({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  function retry() {
    if (failedDownload(error)) {
      // Shown again for a download already tried again: it failed after a retry.
      if (retried.has(error.message) && navigator.onLine !== false) {
        window.location.reload();
        return;
      }
      retried.add(error.message);
    }
    reset();
    void router.invalidate();
  }
  return (
    <div className="status-page">
      <FailureHeader title="We couldn’t load this page.">Check your connection and try again.</FailureHeader>
      <div><Button onClick={retry}>Try again</Button></div>
    </div>
  );
}
