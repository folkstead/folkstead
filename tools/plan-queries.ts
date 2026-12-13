// Read-only queries over docs/plans: every slice's status, and which authorized slices are ready to start.
// See docs/plans/plan-status-format.md.
import { checkPlanDocs, namedRef, namedSlice, parsePlans } from "./plan-status.ts";
import type { PlanDoc, PlanInfo, SliceInfo } from "./plan-status.ts";

const LINK = /\[[^\]]*\]\(([^)]*)\)/;
const OPEN_STATES: readonly SliceInfo["state"][] = ["proposed", "authorized", "in progress"];
const USAGE = ["Usage:", "  node tools/plan-query.ts status [plan | plan/id] [--json]", "  node tools/plan-query.ts ready [--all] [--json]"].join("\n");

export interface Dependency {
  text: string;
  resolved: boolean;
}

export interface SliceRow {
  plan: string;
  slice: SliceInfo;
  dependsOn: Dependency[];
  ready: boolean;
  /** Why an authorized slice is not ready: its gates and its unresolved dependencies. */
  reasons: string[];
}

export interface QueryResult {
  code: number;
  stdout: string;
  stderr: string;
}

function resolves(item: string, plan: PlanInfo, plans: readonly PlanInfo[]): boolean {
  const id = namedSlice(item);
  if (id !== undefined) return plan.slices.some((slice) => slice.id === id && slice.state === "merged");
  const ref = namedRef(item);
  if (ref !== undefined) {
    const owner = plans.find((candidate) => candidate.name === `${ref.plan}.md`);
    if (owner !== undefined) return owner.slices.some((slice) => slice.id === ref.id && slice.state === "merged");
  }
  const target = LINK.exec(item)?.[1];
  if (target === undefined) return false;
  const [file = "", anchor] = target.split("#");
  if (anchor === undefined || anchor === "" || file.includes("://")) return false;
  const name = file.replace(/^\.\//, "");
  const owner = name === "" ? plan : plans.find((candidate) => candidate.name === name);
  return owner?.slices.some((slice) => slice.anchor === anchor && slice.state === "merged") ?? false;
}

function rows(plans: readonly PlanInfo[]): SliceRow[] {
  return plans.flatMap((plan) =>
    plan.slices.map((slice) => {
      const dependsOn = slice.dependsOn.map((text) => ({ text, resolved: resolves(text, plan, plans) }));
      const reasons = [
        ...(slice.gates === null ? [] : [`gates: ${slice.gates}`]),
        ...dependsOn.filter((item) => !item.resolved).map((item) => `waits on: ${item.text}`),
      ];
      return { plan: plan.name, slice, dependsOn, ready: slice.state === "authorized" && reasons.length === 0, reasons };
    }),
  );
}

/** Every slice, in file order, only one plan's (by file name, with or without .md), or only the slice with a given ref. Undefined for an unknown plan or ref. */
export function statusSlices(plans: readonly PlanInfo[], plan: string | undefined): SliceRow[] | undefined {
  if (plan === undefined) return rows(plans);
  if (plan.includes("/")) {
    const found = rows(plans).filter((row) => row.slice.ref === plan);
    return found.length === 0 ? undefined : found;
  }
  const name = plan.endsWith(".md") ? plan : `${plan}.md`;
  // Dependencies resolve against every plan, so filter the rows rather than the plans.
  return plans.some((candidate) => candidate.name === name) ? rows(plans).filter((row) => row.plan === name) : undefined;
}

/** Ready slices, or with `all`, every authorized slice with the reasons it is not ready. */
export function readySlices(plans: readonly PlanInfo[], all: boolean): SliceRow[] {
  return rows(plans).filter((row) => row.slice.state === "authorized" && (all || row.ready));
}

function stateText(slice: SliceInfo): string {
  switch (slice.state) {
    case "authorized":
      return `authorized on ${slice.authorizedOn ?? ""}`;
    case "merged":
      return `merged in #${slice.prs.join(", #")}`;
    default:
      return slice.state;
  }
}

function textLine(row: SliceRow): string {
  const { slice } = row;
  const waits = OPEN_STATES.includes(slice.state) ? row.dependsOn.filter((item) => !item.resolved).map((item) => item.text) : [];
  return [
    slice.ref,
    stateText(slice),
    ...(slice.merge === null ? [] : [`merge: ${slice.merge}`]),
    ...(slice.gates === null ? [] : [`gates: ${slice.gates}`]),
    ...(waits.length === 0 ? [] : [`waits on: ${waits.join(", ")}`]),
  ].join("  ");
}

function jsonRow(row: SliceRow, withReadiness: boolean): Record<string, unknown> {
  const { slice } = row;
  return {
    plan: row.plan,
    id: slice.id,
    ref: slice.ref,
    heading: slice.heading,
    anchor: slice.anchor,
    path: `docs/plans/${row.plan}`,
    line: slice.line,
    state: slice.state,
    authorizedOn: slice.authorizedOn,
    prs: slice.prs,
    dependsOn: row.dependsOn,
    gates: slice.gates,
    parity: slice.parity,
    merge: slice.merge,
    ...(withReadiness ? { ready: row.ready, reasons: row.reasons } : {}),
  };
}

const usage = (message: string): QueryResult => ({ code: 2, stdout: "", stderr: `${message}\n${USAGE}` });

/** Runs a query over the plan files and returns what to print. */
export function runQuery(args: string[], indexText: string, plans: PlanDoc[]): QueryResult {
  const flags = args.filter((arg) => arg.startsWith("--"));
  const words = args.filter((arg) => !arg.startsWith("--"));
  const [command, plan, ...extra] = words;
  if (command !== "status" && command !== "ready") return usage(command === undefined ? "Missing command." : `Unknown command: ${command}.`);
  const allowed = command === "ready" ? ["--json", "--all"] : ["--json"];
  const unknown = flags.find((flag) => !allowed.includes(flag));
  if (unknown !== undefined) return usage(`Unknown option for ${command}: ${unknown}.`);
  if (extra.length > 0 || (command === "ready" && plan !== undefined)) return usage("Too many arguments.");

  if (checkPlanDocs(indexText, plans).problems.length > 0) {
    return { code: 1, stdout: "", stderr: "The plans do not pass the status check. Run pnpm plans:check first." };
  }
  const infos = parsePlans(plans);
  const found = command === "status" ? statusSlices(infos, plan) : readySlices(infos, flags.includes("--all"));
  if (found === undefined) return usage(`Unknown ${plan?.includes("/") === true ? "slice" : "plan"}: ${plan ?? ""}.`);
  const json = flags.includes("--json");
  const stdout = json
    ? JSON.stringify(found.map((row) => jsonRow(row, command === "ready")), null, 2)
    : found.length === 0
      ? "No slices are ready."
      : found.map(textLine).join("\n");
  return { code: 0, stdout, stderr: "" };
}
