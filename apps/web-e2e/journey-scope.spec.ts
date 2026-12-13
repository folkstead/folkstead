import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { crossFeatureJourneys, journeysOutsideFeature, journeysToSkip, parseChangedFeatures, readProjectGraph, scopeJourneys } from "./journey-scope.ts";
import type { Project, ScopeInput } from "./journey-scope.ts";

const projects: Project[] = [
  { name: "web", root: "apps/web", tags: ["layer:web"] },
  { name: "api", root: "apps/api", tags: ["layer:api"] },
  { name: "web-e2e", root: "apps/web-e2e", tags: ["layer:e2e"] },
  { name: "platform-web", root: "libs/platform/web", tags: ["layer:web", "scope:shared"] },
  { name: "a-web", root: "libs/a/web", tags: ["layer:web", "feature:a"] },
  { name: "a-api", root: "libs/a/api", tags: ["layer:api", "feature:a"] },
  { name: "b-web", root: "libs/b/web", tags: ["layer:web", "feature:b"] },
  { name: "c-web", root: "libs/c/web", tags: ["layer:web", "feature:c"] },
  { name: "d-web", root: "libs/d/web", tags: ["layer:web", "feature:d"] },
];
const dependencies = {
  web: ["platform-web", "a-web", "b-web", "c-web", "d-web"],
  api: ["a-api"],
  "web-e2e": [],
  "a-web": ["platform-web"],
  // b builds on c, and d (not scoped) builds on a.
  "b-web": ["c-web", "platform-web"],
  "c-web": ["platform-web"],
  "d-web": ["a-web"],
};
const outside = {
  a: ["b.spec.ts", "c.spec.ts", "isolation.spec.ts"],
  b: ["a.spec.ts"],
  c: ["a.spec.ts", "b.spec.ts"],
};
const input = (changedFiles: string[], event = "pull_request"): ScopeInput => ({ event, changedFiles, projects, dependencies });

describe("scopeJourneys", () => {
  it("skips the journeys outside a scoped feature changed alone, in both its libraries", () => {
    expect(scopeJourneys(input(["libs/c/web/src/page.tsx"]), outside)).toEqual({ kind: "scoped", features: ["b", "c"], skipped: ["a.spec.ts"] });
  });

  it("adds the features that depend on a change, and skips only journeys outside all of them", () => {
    expect(scopeJourneys(input(["libs/b/web/src/page.tsx"]), outside)).toEqual({ kind: "scoped", features: ["b"], skipped: ["a.spec.ts"] });
  });

  it("never skips a cross-feature journey, even when an entry lists it", () => {
    expect(scopeJourneys(input(["libs/b/web/x.ts", "libs/b/web/y.ts"]), { ...outside, b: ["a.spec.ts", "isolation.spec.ts"] })).toMatchObject({
      skipped: ["a.spec.ts"],
    });
  });

  it.each(["merge_group", "push", "workflow_dispatch"])("runs every journey on a %s run", (event) => {
    expect(scopeJourneys(input(["libs/c/web/src/page.tsx"], event), outside)).toMatchObject({ kind: "all" });
  });

  it.each([
    ["an app", "apps/web/src/router.tsx"],
    ["the API app", "apps/api/src/app.module.ts"],
    ["the browser suite", "apps/web-e2e/src/fixtures.ts"],
    ["a shared library", "libs/platform/web/src/api.ts"],
    ["a root file", "package.json"],
    ["the workflow", ".github/workflows/ci.yml"],
    ["a file beside a project but outside its root", "libs/a/webby.ts"],
    ["a feature without an entry", "libs/d/web/src/page.tsx"],
    ["a feature whose dependent has no entry", "libs/a/api/src/a.ts"],
  ])("runs every journey for a change to %s", (_, file) => {
    expect(scopeJourneys(input(["libs/c/web/src/page.tsx", file]), outside)).toMatchObject({ kind: "all" });
  });

  it("runs every journey when no journey is outside the changed features", () => {
    expect(scopeJourneys(input(["libs/b/web/x.ts", "libs/c/web/y.ts"]), { ...outside, b: [] })).toMatchObject({ kind: "all" });
  });

  it("runs every journey when nothing changed", () => {
    expect(scopeJourneys(input([]), outside)).toMatchObject({ kind: "all" });
  });
});

describe("journeysToSkip", () => {
  it("keeps only journeys outside every feature", () => {
    expect(journeysToSkip(["a", "c"], outside)).toEqual(["b.spec.ts"]);
    expect(journeysToSkip([], outside)).toEqual([]);
  });

  it("rejects a feature without an entry", () => {
    expect(() => journeysToSkip(["d"], outside)).toThrow(/no entry/);
    expect(() => parseChangedFeatures("a,d", outside)).toThrow(/Unknown/);
    expect(() => parseChangedFeatures("", outside)).toThrow(/at least one/);
    expect(parseChangedFeatures("a,c", outside)).toEqual(["a", "c"]);
  });
});

describe("journeysOutsideFeature", () => {
  const journeys = new Set(readdirSync(fileURLToPath(new URL("src", import.meta.url))).filter((file) => file.endsWith(".spec.ts")));
  const graph = readProjectGraph({
    graph: {
      nodes: Object.fromEntries(projects.map((project) => [project.name, { name: project.name, data: { root: project.root, tags: [...project.tags] } }])),
      dependencies: {},
    },
  });

  it("lists only journey files that exist, without the cross-feature ones", () => {
    for (const [feature, listed] of Object.entries(journeysOutsideFeature)) {
      for (const journey of listed) {
        expect(journeys, feature).toContain(journey);
        expect(crossFeatureJourneys, feature).not.toContain(journey);
      }
    }
    for (const journey of crossFeatureJourneys) expect(journeys).toContain(journey);
  });

  it("names features that have libraries", () => {
    const tags = readdirSync(fileURLToPath(new URL("../../libs", import.meta.url)));
    for (const feature of Object.keys(journeysOutsideFeature)) expect(tags).toContain(feature);
  });

  it("never lists a journey that reaches a feature's pages", () => {
    // A cheap guard for the Usual Times entry: its pages are reached through Meetups and the account page, and its badge
    // through the Members directory, shared profiles, and Edit Profile.
    for (const journey of journeysOutsideFeature["usual-times"] ?? []) {
      const source = readFileSync(fileURLToPath(new URL("src/" + journey, import.meta.url)), "utf8");
      expect(source, journey).not.toMatch(/meetup|usual.?times|suggested|name: "Members"|\/members(?![-\w])|\/profile(?![-\w])|Edit Profile/i);
    }
    // Discussions are reached through their pages and through Chat, which shows shared topics.
    for (const journey of journeysOutsideFeature.discussions ?? []) {
      const source = readFileSync(fileURLToPath(new URL("src/" + journey, import.meta.url)), "utf8");
      expect(source, journey).not.toMatch(/discussion|conversation|thread|\/chat|meetup/i);
    }
  });

  it("reads the Nx graph file", () => {
    expect(graph.projects).toContainEqual({ name: "a-web", root: "libs/a/web", tags: ["layer:web", "feature:a"] });
    expect(() => readProjectGraph({ graph: { nodes: {} } })).toThrow();
  });
});
