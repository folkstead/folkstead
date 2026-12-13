import { z } from "zod";

// Browser journeys scoped by feature: Slice 12 of docs/plans/ci-and-monorepo-structure.md.
//
// A pull request whose changes all sit inside feature libraries skips the journeys that cannot reach any of the
// features it changes. Everything else runs every journey: a change to an app, the shell, a shared library, this
// suite, a root file, or a feature without an entry below. Merge queue and master runs always run every journey.

/**
 * One entry per feature library, keyed by its `feature:<name>` tag. Each lists the journeys that never reach that
 * feature's code: none of its pages, components, or API routes, directly or through another screen. A journey is
 * listed only when its own feature is already a library; cross-feature journeys (community isolation, first
 * community) and those of features still in the apps are never listed, so they always run.
 *
 * An entry with no journeys is still scoped, but skips nothing: every journey reaches that feature.
 */
export const journeysOutsideFeature: Readonly<Record<string, readonly string[]>> = {
  // Every community page's frame reads Chat's unread summary, and the community switcher in the shell reads Chat's unread totals. The Communities Dashboard also asks Chat for its unread lists.
  // Direct Messages is a part of Chat and carries its tag; the frame's unread total includes its unread summary.
  chat: [],
  // Creating a community lands on Admin's Members & Invitations, so every journey reaches Community Admin.
  "community-admin": [],
  // Every journey signs up into Your Communities and creates its community through the Communities API.
  communities: [],
  // Reached from its own pages and from Chat, whose messages show a shared topic through DiscussionsShareable. These
  // journeys open neither: only Home, Admin, Members, and profiles, which never call Discussions.
  discussions: [
    "available-to-call.spec.ts",
    "community-themes.spec.ts",
    "member-access.spec.ts",
    "member-names.spec.ts",
    "profile-contacts.spec.ts",
    "profile-dates.spec.ts",
    "profile-required.spec.ts",
    "profile-widgets.spec.ts",
    "selected-members.spec.ts",
    "volunteer-interests.spec.ts",
  ],
  // Every journey either adds members through an invitation (the join page) or creates a community, which lands on Admin's
  // Members & Invitations, and that page reads the invitations API.
  invitations: [],
  // Creating a community lands on Admin's Members & Invitations, which lists each member's access.
  members: [],
  // Every journey signs up into Your Communities, whose Communities Dashboard is answered by Communities asking Meetups for its part, and joining lands on Home, which reads Meetups.
  meetups: [],
  // Joining a community lands on Home, whose required-profile card calls the Profile Dates API.
  "profile-dates": [],
  // Reached from Meetups (the meetup and ballot forms, meetup details), the account's Usual Times page, and the Available to
  // call badge, which the Members directory, shared profiles, and Edit Profile read. These journeys open none of them: only
  // Admin's Members & Invitations, the community switcher, and themes.
  "usual-times": [
    "community-switcher.spec.ts",
    "community-themes.spec.ts",
    "member-access.spec.ts",
  ],
};

/** The journeys every scoped run keeps, whatever the entries above say. */
export const crossFeatureJourneys: readonly string[] = ["first-community.spec.ts", "isolation.spec.ts"];

/** The journeys to skip when a pull request's changes reach only these features. */
export function journeysToSkip(features: readonly string[], outside = journeysOutsideFeature): string[] {
  if (features.length === 0) return [];
  const lists = features.map((feature) => {
    const journeys = outside[feature];
    if (journeys === undefined) throw new Error(`Feature "${feature}" has no entry in journeysOutsideFeature.`);
    return journeys;
  });
  const [first, ...rest] = lists;
  return (first ?? []).filter((journey) => !crossFeatureJourneys.includes(journey) && rest.every((list) => list.includes(journey))).sort();
}

export type Project = { name: string; root: string; tags: readonly string[] };

export type ScopeInput = {
  event: string;
  changedFiles: readonly string[];
  projects: readonly Project[];
  /** Each project's direct dependencies, by project name. */
  dependencies: Readonly<Record<string, readonly string[]>>;
};

export type Scope = { kind: "all"; reason: string } | { kind: "scoped"; features: string[]; skipped: string[] };

function featureOf(project: Project) {
  const tags = project.tags.filter((tag) => tag.startsWith("feature:"));
  return tags.length === 1 && tags[0] !== undefined ? tags[0].slice("feature:".length) : undefined;
}

function ownerOf(file: string, projects: readonly Project[]) {
  let owner: Project | undefined;
  for (const project of projects) {
    if (project.root === "." || project.root === "") continue;
    if ((file === project.root || file.startsWith(project.root + "/")) && project.root.length > (owner?.root.length ?? -1)) owner = project;
  }
  return owner;
}

/**
 * Decides which journeys a run needs from the Nx project graph. Only a pull request is ever scoped. Every changed
 * file must belong to a library of a scoped feature; the features reached are those libraries' features and the
 * features of every library that depends on them, directly or not, so a change also runs the journeys of the
 * features built on it.
 */
export function scopeJourneys(input: ScopeInput, outside = journeysOutsideFeature): Scope {
  if (input.event !== "pull_request") return { kind: "all", reason: `A ${input.event} run always runs every journey.` };
  if (input.changedFiles.length === 0) return { kind: "all", reason: "No changed files to scope by." };

  const touched = new Set<Project>();
  for (const file of input.changedFiles) {
    const owner = ownerOf(file, input.projects);
    if (owner === undefined) return { kind: "all", reason: `${file} belongs to no project.` };
    const feature = featureOf(owner);
    if (feature === undefined) return { kind: "all", reason: `${file} is in ${owner.name}, which is not a feature library.` };
    if (outside[feature] === undefined) return { kind: "all", reason: `${file} is in feature "${feature}", which is not scoped.` };
    touched.add(owner);
  }

  const byName = new Map(input.projects.map((project) => [project.name, project]));
  const dependents = new Map<string, string[]>();
  for (const [source, targets] of Object.entries(input.dependencies)) {
    for (const target of targets) dependents.set(target, [...(dependents.get(target) ?? []), source]);
  }
  const reached = new Set<string>();
  const queue = [...touched].map((project) => project.name);
  for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
    if (reached.has(name)) continue;
    reached.add(name);
    queue.push(...(dependents.get(name) ?? []));
  }

  const features = new Set<string>();
  for (const name of reached) {
    const project = byName.get(name);
    const feature = project === undefined ? undefined : featureOf(project);
    if (feature === undefined) continue;
    if (outside[feature] === undefined) return { kind: "all", reason: `${name} depends on the change and is in feature "${feature}", which is not scoped.` };
    features.add(feature);
  }
  const sorted = [...features].sort();
  const skipped = journeysToSkip(sorted, outside);
  if (skipped.length === 0) return { kind: "all", reason: `Every journey reaches ${sorted.join(", ")}.` };
  return { kind: "scoped", features: sorted, skipped };
}

const graphSchema = z.object({
  graph: z.object({
    nodes: z.record(z.string(), z.object({ name: z.string(), data: z.object({ root: z.string(), tags: z.array(z.string()).optional() }) })),
    dependencies: z.record(z.string(), z.array(z.object({ source: z.string(), target: z.string() }))),
  }),
});

/** Reads the output of `nx graph --file=<path>.json`. */
export function readProjectGraph(json: unknown): Pick<ScopeInput, "projects" | "dependencies"> {
  const { graph } = graphSchema.parse(json);
  const projects = Object.values(graph.nodes).map((node) => ({ name: node.name, root: node.data.root, tags: node.data.tags ?? [] }));
  const dependencies = Object.fromEntries(Object.entries(graph.dependencies).map(([source, edges]) => [source, edges.map((edge) => edge.target)]));
  return { projects, dependencies };
}

/** Reads the `--changed-features=a,b` value the CI journeys step passes, rejecting a feature without an entry. */
export function parseChangedFeatures(value: string, outside = journeysOutsideFeature): string[] {
  const features = value.split(",").filter((feature) => feature !== "");
  if (features.length === 0) throw new Error("--changed-features needs at least one feature.");
  for (const feature of features) {
    if (outside[feature] === undefined) throw new Error(`Unknown scoped feature "${feature}".`);
  }
  return features;
}
