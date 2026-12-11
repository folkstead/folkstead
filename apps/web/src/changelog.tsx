import { useEffect, useRef, useState } from "react";
import { Button } from "../../../libs/ui/src/controls";

// A separate chunk, so the history stays out of the main bundle.
const loadReleases = async () => (await import("virtual:folkstead-changelog")).default;
type Release = Awaited<ReturnType<typeof loadReleases>>[number];
type Load = { status: "loading" | "error" } | { status: "ready"; releases: Release[] };
const repository = "https://github.com/folkstead/folkstead";
const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

function ReleaseEntry({ release }: { release: Release }) {
  const { version, date, changes } = release;
  const [path, label] = "prNumber" in release
    ? [`/pull/${release.prNumber}`, `PR #${release.prNumber}`]
    : [`/commit/${release.commitSha}`, `Commit ${release.commitSha.slice(0, 7)}`];
  return (
    <article className="changelog-release" aria-labelledby={`release-${version}`}>
      <h3 id={`release-${version}`}>v{version}</h3>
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

function ReleaseEntries() {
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
      {load.status === "loading" && <p className="hint" role="status">Loading changelog…</p>}
      {load.status === "error" && <div className="row">
        <p className="error" role="alert">We couldn’t load the changelog.</p>
        <Button variant="secondary" onClick={() => setAttempt((current) => current + 1)}>Try again</Button>
      </div>}
      {load.status === "ready" && load.releases.map((release) => <ReleaseEntry key={release.version} release={release} />)}
    </>
  );
}

/** The app version beside the brand. It opens what changed in each version, from the git history the app was built from. */
export function HeaderChangelog() {
  const version = import.meta.env.VITE_FOLKSTEAD_APP_VERSION;
  const [opened, setOpened] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const history = useRef<HTMLElement>(null);
  return (
    <>
      <button type="button" className="header-version" aria-label={`Open changelog, version ${version}`} aria-haspopup="dialog" ref={trigger}
        onClick={() => {
          dialog.current?.showModal();
          if (history.current) history.current.scrollTop = 0;
          setOpened(true);
        }}>
        v{version}
      </button>
      <dialog className="changelog-dialog" ref={dialog} aria-labelledby="header-changelog-title" onClose={(event) => {
        // A queued close event can arrive after the dialog has reopened.
        if (event.currentTarget.open) return;
        trigger.current?.focus();
      }}>
        <div className="changelog-heading">
          <h2 id="header-changelog-title">Changelog</h2>
          <button type="button" className="changelog-close" aria-label="Close changelog" onClick={() => dialog.current?.close()}>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <section className="changelog-history" aria-label="Release history" tabIndex={0} ref={history}>
          {opened && <ReleaseEntries />}
        </section>
      </dialog>
    </>
  );
}
