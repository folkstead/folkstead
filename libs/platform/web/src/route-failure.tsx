import { Link, useRouter } from "@tanstack/react-router";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { Button, PageHeader } from "@folkstead/ui/controls";

/**
 * True when the browser could not fetch a part of the app that downloads on demand. The messages are the ones Chrome,
 * Firefox, and Safari give, the same that TanStack Router's own lazy routes check.
 */
function failedDownload(error: unknown): error is Error {
  return error instanceof Error && ["Failed to fetch dynamically imported module", "error loading dynamically imported module", "Importing a module script failed"]
    .some((start) => error.message.startsWith(start));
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
      <PageHeader title="We couldn’t load this page.">Check your connection and try again.</PageHeader>
      <div className="row">
        <Button onClick={retry}>Try again</Button>
        <Button asChild variant="secondary"><Link to="/communities">Your Communities</Link></Button>
      </div>
    </div>
  );
}
