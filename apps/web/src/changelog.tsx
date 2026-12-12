import { useEffect, useId, useRef, useState } from "react";
import { z } from "zod";
import { Button, Skeleton, SkeletonRegion } from "../../../libs/ui/src/controls";
import { isNative } from "./native";

// A separate chunk, so the history stays out of the main bundle.
const loadReleases = async () => (await import("virtual:folkstead-changelog")).default;
type Release = Awaited<ReturnType<typeof loadReleases>>[number];
type Load = { status: "loading" | "error" } | { status: "ready"; releases: Release[] };
const repository = "https://github.com/folkstead/folkstead";
const releaseVersion = /^\d+\.\d+\.\d+$/;
const versionOrder = new Intl.Collator("en", { numeric: true });
const releaseCheckInterval = 3 * 60_000;
const releaseBase = z.object({ version: z.string(), date: z.string(), changes: z.array(z.string()) });
/** What `/changelog.json` serves: the same releases the build bundles, newest first. */
const releasesSchema = z.array(z.union([
  releaseBase.extend({ prNumber: z.number().int().positive() }),
  releaseBase.extend({ commitSha: z.string() }),
]));
// A modal dialog or a form with unsaved input must never be interrupted by the update prompt.
const formEditing = "[data-release-editing]";
const automaticDialogBlockers = `dialog[open], ${formEditing}`;
const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

function ReleaseEntry({ release }: { release: Release }) {
  const { version, date, changes } = release;
  const titleId = useId();
  const [path, label] = "prNumber" in release
    ? [`/pull/${release.prNumber}`, `PR #${release.prNumber}`]
    : [`/commit/${release.commitSha}`, `Commit ${release.commitSha.slice(0, 7)}`];
  return (
    <article className="changelog-release" aria-labelledby={titleId}>
      <h3 id={titleId}>v{version}</h3>
      <p className="meta">
        <a href={repository + path} target="_blank" rel="noopener noreferrer">{label}<span className="sr-only"> (opens in a new tab)</span></a>
        {" · "}
        <time dateTime={date}>{dateFormat.format(new Date(date))}</time>
      </p>
      <ul>
        {[...changes].reverse().map((change, index) => <li key={index}>{change}</li>)}
      </ul>
    </article>
  );
}

/** Placeholder entries shaped like a release: version, link and date, then the changes. */
function ReleaseSkeleton() {
  return (
    <SkeletonRegion label="Loading changelog">
      {[0, 1, 2].map((entry) => (
        <div key={entry} className="changelog-release" aria-hidden="true">
          <Skeleton shape="line" width="4rem" />
          <Skeleton shape="line" className="meta" width="11rem" />
          <div className="changelog-skeleton-changes">
            <Skeleton shape="line" className="hint" width="85%" />
            <Skeleton shape="line" className="hint" width="70%" />
          </div>
        </div>
      ))}
    </SkeletonRegion>
  );
}

function ReleaseList({ releases }: { releases: Release[] }) {
  return <>{releases.map((release) => <ReleaseEntry key={release.version} release={release} />)}</>;
}

function BundledReleases() {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setLoad({ status: "loading" });
    loadReleases().then(
      (releases) => current && setLoad({ status: "ready", releases }),
      () => current && setLoad({ status: "error" }),
    );
    return () => {
      current = false;
    };
  }, [attempt]);
  return (
    <>
      {load.status === "loading" && <ReleaseSkeleton />}
      {load.status === "error" && <div className="row">
        <p className="error" role="alert">We couldn’t load the changelog.</p>
        <Button variant="secondary" onClick={() => setAttempt((current) => current + 1)}>Try again</Button>
      </div>}
      {load.status === "ready" && <ReleaseList releases={load.releases} />}
    </>
  );
}

/**
 * The changelog dialog and the way to open it. A trigger calls `open`; closing returns focus through `returnFocus`.
 * The dialog stays mounted, so its owner may unmount the control that opened it (a closing menu, for example).
 */
export function useChangelogDialog(titleId: string, returnFocus: () => void) {
  const [opened, setOpened] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const history = useRef<HTMLElement>(null);
  const open = () => {
    dialog.current?.showModal();
    if (history.current) history.current.scrollTop = 0;
    setOpened(true);
  };
  const element = (
    <dialog className="changelog-dialog" ref={dialog} aria-labelledby={titleId} onClose={(event) => {
      // A queued close event can arrive after the dialog has reopened.
      if (event.currentTarget.open) return;
      returnFocus();
    }}>
      <div className="changelog-heading">
        <h2 id={titleId}>Changelog</h2>
        <button type="button" className="changelog-close" aria-label="Close changelog" onClick={() => dialog.current?.close()}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </div>
      <section className="changelog-history" aria-label="Release history" tabIndex={0} ref={history}>
        {opened && <BundledReleases />}
      </section>
    </dialog>
  );
  return { open, element };
}

/** The app version beside the brand. It opens what changed in each version, from the git history the app was built from. */
export function HeaderChangelog() {
  const version = import.meta.env.VITE_FOLKSTEAD_APP_VERSION;
  const trigger = useRef<HTMLButtonElement>(null);
  const changelog = useChangelogDialog("header-changelog-title", () => trigger.current?.focus());
  return (
    <>
      <button type="button" className="header-version" aria-label={`Open changelog, version ${version}`} aria-haspopup="dialog" ref={trigger}
        onClick={changelog.open}>
        v{version}
      </button>
      {changelog.element}
    </>
  );
}

/**
 * Offers a refresh when a release newer than this one exists. A build outside a release (`-dev`) has nothing to compare.
 * It never interrupts a modal dialog or a form with unsaved input; it appears once they are gone.
 */
export function ReleaseUpdate({ version }: { version: string }) {
  const [available, setAvailable] = useState<Release[]>([]);
  const dialog = useRef<HTMLDialogElement>(null);
  const dismissed = useRef<string>(undefined);

  useEffect(() => {
    // The app bundles its own assets, so a refresh could not load a newer release.
    if (isNative || !releaseVersion.test(version)) return;
    const controller = new AbortController();
    let checking = false;
    async function check() {
      if (document.visibilityState !== "visible" || checking) return;
      checking = true;
      try {
        const response = await fetch("/changelog.json", { cache: "no-store", signal: controller.signal });
        if (!response.ok) return;
        const releases = releasesSchema.parse(await response.json());
        if (!controller.signal.aborted) {
          setAvailable(releases.filter((release) => releaseVersion.test(release.version) && versionOrder.compare(release.version, version) > 0));
        }
      } catch {
        // A failed or malformed check is retried at the next focus or interval.
      } finally {
        checking = false;
      }
    }
    void check();
    const interval = window.setInterval(() => void check(), releaseCheckInterval);
    const onFocus = () => void check();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [version]);

  const latest = available[0]?.version;
  useEffect(() => {
    const node = dialog.current;
    if (!latest || !node) return;
    const show = () => {
      if (node.open || dismissed.current === latest || document.visibilityState !== "visible"
        || document.querySelector(automaticDialogBlockers)) return;
      node.showModal();
      // showModal focuses the first focusable element, the scrollable history, which would show a focus ring around the whole list.
      node.querySelector<HTMLElement>(".release-update-actions button")?.focus();
    };
    show();
    const observer = new MutationObserver(show);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open", "data-release-editing"] });
    document.addEventListener("visibilitychange", show);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", show);
    };
  }, [latest]);

  if (!latest) return null;
  return (
    <dialog className="changelog-dialog release-update-dialog" ref={dialog} aria-labelledby="release-update-title" aria-describedby="release-update-copy"
      onCancel={() => {
        dismissed.current = latest;
      }}>
      <div className="release-update-heading">
        <h2 id="release-update-title">A new version is available</h2>
        <p id="release-update-copy" className="hint">Refresh Folkstead to get these updates.</p>
      </div>
      <section className="changelog-history" aria-label="What changed" tabIndex={0}>
        <ReleaseList releases={available} />
      </section>
      <div className="release-update-actions">
        <Button onClick={() => {
          // A form that started after the prompt opened keeps its input: close and wait.
          if (document.querySelector(formEditing)) dialog.current?.close();
          else window.location.reload();
        }}>OK, refresh</Button>
      </div>
    </dialog>
  );
}
