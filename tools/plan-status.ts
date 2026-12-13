// Format check for docs/plans: each plan's status line, each slice's field list, no slice tables,
// and a planning index with exactly one row per plan file. See docs/plans/plan-status-format.md.

const MONTHS = "Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec";
const EXPECTED =
  "Expected a field list directly under the heading: - **Status:** <proposed | authorized on Mon D, YYYY | in progress | merged in #N | not kept | superseded by …>, then optional - **Merge:** <on green | after testing>, - **Depends on:** …, - **Gates:** …, and - **Parity:** … items, one per line.";
const PLAN_EXPECTED = "Expected a line **Status:** <proposed | active | complete | superseded>.";
const PLAN_STATUS = /^\*\*Status:\*\* (proposed|active|complete|superseded)$/;
const STATE = new RegExp(
  `^(?:proposed|authorized on (?:${MONTHS}) \\d{1,2}, \\d{4}|in progress|merged in #\\d+(?:(?:, and |, | and )#\\d+)*|not kept)$`,
);
const FIELD = /^- \*\*([^*:]+):\*\* ?(.*)$/;
const LIST_ITEM = /^(?:[-*+]|\d+\.)\s/;
const FIELD_NAMES: ReadonlySet<string> = new Set(["Merge", "Depends on", "Gates", "Parity"])
const MERGE_POLICIES: ReadonlySet<string> = new Set(["on green", "after testing"]);
const LINK = /\[[^\]]*\]\(([^)]*)\)/g;
const MASK = "";

export interface PlanDoc {
  name: string;
  text: string;
}

export interface PlanCheck {
  problems: string[];
  plans: number;
  slices: number;
}

interface Slice {
  id: string;
  line: number;
  dependsOn: string[];
}

export type SliceState = "proposed" | "authorized" | "in progress" | "merged" | "not kept" | "superseded";

/** One slice, as parsed from its heading and Status line. */
export interface SliceInfo {
  id: string;
  /** The short stable reference, `<plan file name without .md>/<id>`. */
  ref: string;
  heading: string;
  /** GitHub heading slug, without the leading #. */
  anchor: string;
  /** The line number of the slice's Status line. */
  line: number;
  state: SliceState;
  authorizedOn: string | null;
  prs: number[];
  /** Raw Depends on items. */
  dependsOn: string[];
  gates: string | null;
  parity: string[];
  /** The merge policy recorded at authorization: `on green` or `after testing`, or null when none is set. */
  merge: string | null;
}

export interface PlanInfo {
  name: string;
  /** The plan's own state (proposed, active, complete, superseded), or null when it has no valid status line. */
  state: string | null;
  /** Slices with a well-formed Status line, in file order. */
  slices: SliceInfo[];
}

/** The GitHub-style anchor for a heading: lowercase, only letters, digits, spaces, hyphens, and underscores, spaces as hyphens. */
export function headingAnchor(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, "")
    .replace(/ /g, "-");
}

/** The id a `Depends on: Slice <id>` item names, or undefined for any other item. */
export function namedSlice(item: string): string | undefined {
  return /^Slice (\S+)$/.exec(item)?.[1]?.replace(/[:.,;—–-]+$/, "");
}

/** The lines with fenced code blocks emptied, so line numbers still match the file. */
function withoutFences(lines: string[]): string[] {
  let fence: string | undefined;
  return lines.map((line) => {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence === undefined) {
      if (marker === undefined) return line;
      fence = marker;
      return "";
    }
    if (marker?.startsWith(fence) === true) fence = undefined;
    return "";
  });
}

const SLICE_ID = /^(?:\d+[a-z]?|[A-Z][a-z]?)$/;
const BARE_REF = /^([a-z0-9][a-z0-9-]*)\/(\S+)$/;

/** The plan and slice id a bare `<plan>/<id>` dependency item names, or undefined for any other item. */
export function namedRef(item: string): { plan: string; id: string } | undefined {
  const match = BARE_REF.exec(item);
  return match === null ? undefined : { plan: match[1] ?? "", id: match[2] ?? "" };
}

/** The slice id a heading starts with (`Slice <id>` or `<n>.`), or undefined when it has no valid one. */
function sliceId(heading: string): string | undefined {
  const token = /^Slice (\S+)/.exec(heading)?.[1];
  const id = token !== undefined ? token.replace(/[:.,;—–-]+$/, "") : /^(\d+[a-z]?)\.\s/.exec(heading)?.[1];
  return id !== undefined && SLICE_ID.test(id) ? id : undefined;
}

function splitList(value: string): string[] {
  const links: string[] = [];
  const masked = value.replace(LINK, (link) => {
    links.push(link);
    return `${MASK}${links.length - 1}${MASK}`;
  });
  return masked
    .split(/\s*,\s*(?:and\s+)?|\s+and\s+/)
    .map((item) => item.replace(new RegExp(`${MASK}(\\d+)${MASK}`, "g"), (_, n: string) => links[Number(n)] ?? "").trim())
    .filter((item) => item !== "");
}

type StatusFields = Pick<SliceInfo, "state" | "authorizedOn" | "prs" | "dependsOn" | "gates" | "parity" | "merge">;
type Parsed = ({ ok: true } & StatusFields) | { ok: false; reason: string };

function stateOf(text: string): Pick<SliceInfo, "state" | "authorizedOn" | "prs"> {
  if (text.startsWith("authorized on ")) return { state: "authorized", authorizedOn: text.slice("authorized on ".length), prs: [] };
  if (text.startsWith("merged in ")) return { state: "merged", authorizedOn: null, prs: Array.from(text.matchAll(/#(\d+)/g), (match) => Number(match[1])) };
  if (text === "in progress" || text === "not kept") return { state: text, authorizedOn: null, prs: [] };
  return { state: "proposed", authorizedOn: null, prs: [] };
}

function parseSliceStatus(block: string[]): Parsed {
  const items: { name: string; value: string }[] = [];
  for (const line of block) {
    const field = FIELD.exec(line);
    if (field !== null) {
      items.push({ name: field[1] ?? "", value: (field[2] ?? "").trim() });
    } else if (/^\s+\S/.test(line) && items.length > 0) {
      const last = items[items.length - 1];
      if (last !== undefined) last.value = `${last.value} ${line.trim()}`.trim();
    } else if (line.startsWith("- ")) {
      return { ok: false, reason: `"${line.trim()}" is not a field; fields are Status, Merge, Depends on, Gates, and Parity, written as - **Name:** value` };
    } else {
      return { ok: false, reason: `"${line.trim()}" directly follows the field list; leave a blank line after the list` };
    }
  }
  const status = items[0];
  if (status === undefined || status.name !== "Status") return { ok: false, reason: "Status must be the first item" };
  let info: Pick<SliceInfo, "state" | "authorizedOn" | "prs">;
  if (STATE.test(status.value)) {
    info = stateOf(status.value);
  } else if (status.value.startsWith("superseded by ")) {
    if (status.value.slice("superseded by ".length).trim() === "") return { ok: false, reason: "superseded by names nothing" };
    info = { state: "superseded", authorizedOn: null, prs: [] };
  } else if (status.value.startsWith("merged")) {
    return { ok: false, reason: "a merged slice must name its PR, as merged in #N, with no trailing period" };
  } else {
    return { ok: false, reason: "the state is not one of the allowed states, or has a trailing period" };
  }
  const seen = new Set<string>();
  let dependsOn: string[] = [];
  let gates: string | null = null;
  let parity: string[] = [];
  let merge: string | null = null;
  for (const { name, value } of items.slice(1)) {
    if (!FIELD_NAMES.has(name)) return { ok: false, reason: `${name} is not a field; fields are Status, Merge, Depends on, Gates, and Parity` };
    if (seen.has(name)) return { ok: false, reason: `${name} is given more than once` };
    seen.add(name);
    if (value === "") return { ok: false, reason: `${name} is empty` };
    if (name === "Depends on") dependsOn = splitList(value);
    if (name === "Gates") gates = value;
    if (name === "Merge") {
      if (!MERGE_POLICIES.has(value)) return { ok: false, reason: `Merge must be "on green" or "after testing", not "${value}"` };
      merge = value;
    }
    if (name === "Parity") {
      parity = splitList(value);
      const bad = parity.filter((item) => !/^[A-Z]{1,2}\d+$/.test(item));
      if (bad.length > 0) return { ok: false, reason: `Parity items must be row ids such as M12, not ${bad.join(", ")}` };
    }
  }
  return { ok: true, ...info, dependsOn, gates, parity, merge };
}

function dependencyProblems(path: string, slice: Slice, ids: ReadonlySet<string>, planNames: ReadonlySet<string>): string[] {
  const found: string[] = [];
  const where = `${path}:${slice.line}: Slice "${slice.id}"`;
  for (const item of slice.dependsOn) {
    const id = namedSlice(item);
    if (id !== undefined) {
      if (!ids.has(id)) found.push(`${where} depends on Slice ${id}, which is not a slice of this plan.`);
      continue;
    }
    for (const link of item.matchAll(LINK)) {
      const file = (link[1] ?? "").split("#")[0]?.replace(/^\.\//, "") ?? "";
      if (file === "" || file.includes("://")) continue;
      if (!planNames.has(file)) found.push(`${where} depends on ${file}, which is not a file in docs/plans/.`);
    }
  }
  return found;
}

function tableProblems(path: string, lines: string[]): string[] {
  const found: string[] = [];
  lines.forEach((line, index) => {
    const next = lines[index + 1] ?? "";
    if (!line.trimStart().startsWith("|") || !/^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(next)) return;
    const cells = line.split("|").map((cell) => cell.trim().toLowerCase());
    if (cells.includes("status")) {
      found.push(`${path}:${index + 1}: Plans no longer carry slice tables. Remove this Status table; status lives in each slice's Status item.`);
    }
  });
  return found;
}

/** Problems in one plan file. `planNames` are the file names in docs/plans/. */
export function planProblems(path: string, text: string, planNames: ReadonlySet<string>): string[] {
  return inspectPlan(path, text, planNames).problems;
}

function inspectPlan(path: string, text: string, planNames: ReadonlySet<string>): { problems: string[]; slices: number; info: PlanInfo } {
  const lines = withoutFences(text.split(/\r?\n/));
  const problems: string[] = [];

  const h1 = lines.findIndex((line) => line.startsWith("# "));
  const header = lines.slice(h1 + 1, h1 + 11);
  const statusLine = h1 < 0 ? undefined : header.find((line) => line.startsWith("**Status:**"));
  const planState = statusLine === undefined ? undefined : PLAN_STATUS.exec(statusLine.trimEnd())?.[1];
  if (statusLine === undefined || planState === undefined) {
    const old = h1 < 0 ? undefined : header.find((line) => line.startsWith("Status:"));
    const shown = statusLine ?? old;
    const at = shown === undefined ? Math.max(h1, 0) : h1 + 1 + header.indexOf(shown);
    const lead = old !== undefined && statusLine === undefined ? "The plan uses the old Status line." : "The plan needs a status line within 10 lines of its heading.";
    problems.push(`${path}:${at + 1}: ${lead} ${PLAN_EXPECTED} Put any explanation in its own paragraph after a blank line.`);
  }

  const slices: Slice[] = [];
  const model: SliceInfo[] = [];
  const anchors = new Map<string, number>();
  const idLines = new Map<string, number>();
  const planName = path.replace(/^.*\//, "");
  lines.forEach((line, index) => {
    const heading = /^#{2,3}\s+(.+?)\s*$/.exec(line)?.[1];
    if (heading === undefined) return;
    const start = lines.findIndex((candidate, at) => at > index && candidate.trim() !== "");
    const first = lines[start];
    const named = /^Slice \S+/.test(heading) || /^\d+[a-z]?\.\s/.test(heading);
    if (first?.startsWith("Status:") === true) {
      const oldId = sliceId(heading) ?? heading;
      slices.push({ id: oldId, line: start + 1, dependsOn: [] });
      problems.push(`${path}:${start + 1}: Slice "${oldId}" uses the old Status line. ${EXPECTED}`);
      return;
    }
    if (first?.startsWith("- **Status:**") !== true) {
      if (named) problems.push(`${path}:${index + 1}: Slice "${sliceId(heading) ?? heading}" has no field list with a Status item directly under its heading. ${EXPECTED}`);
      return;
    }
    const id = sliceId(heading);
    if (id === undefined) {
      problems.push(
        `${path}:${start + 1}: Slice "${heading}" needs an id: start its heading with "Slice <n>" (or "<n>."), using the next unused number or a letter suffix such as 3a. Slices are never renumbered.`,
      );
      return;
    }
    const earlier = idLines.get(id);
    if (earlier !== undefined) {
      problems.push(`${path}:${start + 1}: Slice id "${id}" is already used by the slice at line ${earlier}. Slice ids must be unique within a plan; use the next unused number or a letter suffix such as 3a.`);
    } else {
      idLines.set(id, start + 1);
    }
    let end = start;
    while (end < lines.length && (lines[end] ?? "").trim() !== "" && !/^#{1,6}\s/.test(lines[end] ?? "")) end += 1;
    const block = lines.slice(start, end).map((row) => row.trimEnd());
    const after = lines.slice(end).find((candidate) => candidate.trim() !== "");
    const listProblem = after !== undefined && LIST_ITEM.test(after) && (lines[end] ?? "").trim() === "";
    const parsed = listProblem
      ? ({ ok: false, reason: "a list follows the field list, and Markdown would render them as one list; add a lead-in sentence or prose between them" } as const)
      : parseSliceStatus(block);
    if (parsed.ok) {
      slices.push({ id, line: start + 1, dependsOn: parsed.dependsOn });
      const base = headingAnchor(heading);
      const seen = anchors.get(base) ?? 0;
      anchors.set(base, seen + 1);
      model.push({
        id,
        ref: `${planName.replace(/\.md$/, "")}/${id}`,
        heading,
        anchor: seen === 0 ? base : `${base}-${seen}`,
        line: start + 1,
        state: parsed.state,
        authorizedOn: parsed.authorizedOn,
        prs: parsed.prs,
        dependsOn: parsed.dependsOn,
        gates: parsed.gates,
        parity: parsed.parity,
        merge: parsed.merge,
      });
    } else {
      slices.push({ id, line: start + 1, dependsOn: [] });
      problems.push(`${path}:${start + 1}: Slice "${id}" has a malformed field list: ${parsed.reason}. ${EXPECTED}`);
    }
  });

  const ids = new Set(slices.map((slice) => slice.id));
  for (const slice of slices) problems.push(...dependencyProblems(path, slice, ids, planNames));
  problems.push(...tableProblems(path, lines));
  return { problems, slices: slices.length, info: { name: planName, state: planState ?? null, slices: model } };
}

/** The structured slices of each plan. Slices with a malformed Status line are left out; run the check first. */
export function parsePlans(plans: PlanDoc[]): PlanInfo[] {
  const names = new Set(plans.map((plan) => plan.name));
  return plans.map((plan) => inspectPlan(`docs/plans/${plan.name}`, plan.text, names).info);
}

/** Problems in the planning index: one table row per plan file, and no row without a file. */
export function indexProblems(path: string, text: string, planNames: ReadonlySet<string>): string[] {
  const rows = new Map<string, number[]>();
  withoutFences(text.split(/\r?\n/)).forEach((line, index) => {
    if (!line.trimStart().startsWith("|")) return;
    const linked = new Set(Array.from(line.matchAll(/\]\(plans\/([^)#\s]+\.md)(?:#[^)]*)?\)/g), (match) => match[1] ?? ""));
    for (const name of linked) rows.set(name, [...(rows.get(name) ?? []), index + 1]);
  });
  const found: string[] = [];
  for (const [name, at] of rows) {
    if (!planNames.has(name)) found.push(`${path}:${at[0]}: The row links plans/${name}, which does not exist.`);
    for (const line of at.slice(1)) found.push(`${path}:${line}: plans/${name} appears in more than one row; keep exactly one.`);
  }
  for (const name of [...planNames].sort()) {
    if (!rows.has(name)) found.push(`${path}:1: plans/${name} has no row in the planning index. Add one so agents can find it.`);
  }
  return found;
}

/** Checks the index and every plan file. */
export function checkPlanDocs(indexText: string, plans: PlanDoc[]): PlanCheck {
  const names = new Set(plans.map((plan) => plan.name));
  const problems = indexProblems("docs/plans.md", indexText, names);
  let slices = 0;
  const inspected = plans.map((plan) => inspectPlan(`docs/plans/${plan.name}`, plan.text, names));
  const refs = new Set(inspected.flatMap((result) => result.info.slices.map((slice) => slice.ref)));
  for (const result of inspected) {
    problems.push(...result.problems);
    slices += result.slices;
    for (const slice of result.info.slices) {
      for (const item of slice.dependsOn) {
        const ref = namedRef(item);
        if (ref !== undefined && names.has(`${ref.plan}.md`) && !refs.has(item)) {
          problems.push(`docs/plans/${result.info.name}:${slice.line}: Slice "${slice.id}" depends on ${item}, which is not a slice of ${ref.plan}.md.`);
        }
      }
    }
  }
  return { problems, plans: plans.length, slices };
}
