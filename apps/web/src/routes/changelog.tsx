import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BackLink, Button, PageHeader } from "../../../../libs/ui/src/controls";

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
    <article className="panel stack-tight changelog-release" aria-labelledby={`release-${version}`}>
      <h2 id={`release-${version}`}>v{version}</h2>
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

/** What changed in each version of Folkstead, from the git history it was built from. */
export function ChangelogPage() {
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
      <div className="page-toolbar">
        <BackLink><Link to="/communities">Back to Your Communities</Link></BackLink>
      </div>
      <PageHeader title="Changelog" />
      <div className="changelog stack">
        {load.status === "loading" && <p className="hint" role="status">Loading changelog…</p>}
        {load.status === "error" && <div className="row">
          <p className="error" role="alert">We couldn’t load the changelog.</p>
          <Button variant="secondary" onClick={() => setAttempt((current) => current + 1)}>Try again</Button>
        </div>}
        {load.status === "ready" && load.releases.map((release) => <ReleaseEntry key={release.version} release={release} />)}
      </div>
    </>
  );
}
