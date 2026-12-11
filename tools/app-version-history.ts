import { execFileSync } from "node:child_process";

/** The repository's first commit: the app version is 0.0.0 here. */
export const defaultBaseline = "ad6d0133ef63235e1efee10df3711623ef905676";

export type Release = { version: string; date: string; changes: string[] } & ({ prNumber: number } | { commitSha: string });

export interface HistoryOptions {
  /** The repository to read. Defaults to the current directory. */
  cwd?: string;
  /** Names the pull request of the newest release, whose commit (a test merge) has no pull request page of its own. */
  prNumber?: number;
}

interface Integration {
  commit: string;
  date: string;
  parents: string[];
  subject: string;
}

/**
 * One release per first-parent commit after the baseline, newest first, with the baseline as the oldest.
 * Each release applies the strongest bump among the non-merge commits it introduces.
 * `changes` lists their subjects, newest first.
 */
export function releaseHistory(baseline: string = defaultBaseline, options: HistoryOptions = {}): Release[] {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: options.cwd, encoding: "utf8" }).trim();
  const base = git("rev-parse", `${baseline}^{commit}`);
  const integrations = integrationsIn(git, "--first-parent", "--reverse", `${base}..HEAD`);
  const [first] = integrations;
  const firstParent = first === undefined ? git("rev-parse", "HEAD") : first.parents[0];
  if (firstParent !== base) throw new Error(`Version baseline ${baseline} must be in the first-parent history of HEAD.`);

  const version: [number, number, number] = [0, 0, 0];
  const releases: Release[] = [];
  const add = (integration: Integration, commits: Commit[], newest: boolean) => {
    const pr = integration.parents.length > 1
      ? /^Merge pull request #([1-9]\d*)(?=$|[ :])/.exec(integration.subject)
      : / \(#([1-9]\d*)\)$/.exec(integration.subject);
    const squashed = integration.parents.length === 1 && pr?.[0] !== undefined ? pr[0] : undefined;
    const prNumber = newest && options.prNumber !== undefined ? options.prNumber : pr?.[1] === undefined ? undefined : Number(pr[1]);
    releases.push({
      version: version.join("."),
      date: integration.date,
      // The entry links its pull request, so the squash subject's own number is redundant.
      changes: commits.map(({ subject }) => squashed !== undefined && subject.endsWith(squashed) ? subject.slice(0, -squashed.length) : subject),
      ...(prNumber === undefined ? { commitSha: integration.commit } : { prNumber }),
    });
  };

  const [root] = integrationsIn(git, "-1", base);
  if (root === undefined) throw new Error(`Version baseline ${baseline} was not found.`);
  add(root, commitsIn(git, base), integrations.length === 0);
  integrations.forEach((integration, index) => {
    const commits = commitsIn(git, `${integration.commit}^1..${integration.commit}`);
    const bump = commits.reduce((strongest, { message }) => Math.min(strongest, bumpFor(message)), 2);
    if (bump === 0) {
      version[0] += 1;
      version[1] = 0;
      version[2] = 0;
    } else if (bump === 1) {
      version[1] += 1;
      version[2] = 0;
    } else {
      version[2] += 1;
    }
    add(integration, commits, index === integrations.length - 1);
  });
  return releases.reverse();
}

type Git = (...args: string[]) => string;
interface Commit {
  subject: string;
  message: string;
}

function integrationsIn(git: Git, ...revisions: string[]): Integration[] {
  const fields = git("log", "-z", "--format=%H%x00%cs%x00%P%x00%s", ...revisions).split("\0");
  const integrations: Integration[] = [];
  for (let index = 0; index + 3 < fields.length; index += 4) {
    integrations.push({
      commit: fields[index] ?? "",
      date: fields[index + 1] ?? "",
      parents: (fields[index + 2] ?? "").split(" ").filter(Boolean),
      subject: fields[index + 3] ?? "",
    });
  }
  return integrations;
}

function commitsIn(git: Git, revisions: string): Commit[] {
  const fields = git("log", "-z", "--no-merges", "--format=%s%x00%B", revisions).split("\0");
  const commits: Commit[] = [];
  for (let index = 0; index + 1 < fields.length; index += 2) {
    commits.push({ subject: fields[index] ?? "", message: fields[index + 1] ?? "" });
  }
  return commits;
}

/** 0 = major, 1 = minor, 2 = patch. Only the subject and BREAKING footers count. */
function bumpFor(message: string): 0 | 1 | 2 {
  const subject = message.split("\n", 1)[0] ?? "";
  const footer = message.search(/\r?\n[ \t]*\r?\n(?:[\w-]+|BREAKING CHANGE)(?:: | #)\S/);
  if (
    /^[a-z][a-z0-9-]*(?:\([^\s()]+\))?!: \S/i.test(subject) ||
    (footer >= 0 && /^BREAKING[ -]CHANGE: \S/m.test(message.slice(footer)))
  ) return 0;
  return /^feat(?:\([^\s()]+\))?: \S/i.test(subject) ? 1 : 2;
}
