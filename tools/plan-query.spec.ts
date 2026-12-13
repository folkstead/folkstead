import { describe, expect, it } from "vitest";
import { headingAnchor, parsePlans } from "./plan-status.ts";
import { readySlices, runQuery, statusSlices } from "./plan-queries.ts";

const plan = (body: string) => `# Plan\n\n**Status:** active\n\n${body}\n`;
const slice = (title: string, status: string, ...fields: string[]) =>
  `## ${title}\n\n${[`Status: ${status}`, ...fields].map((field) => `- **${field.replace(": ", ":** ")}`).join("\n")}\n`;
const doc = (name: string, ...slices: string[]) => ({ name, text: plan(slices.join("\n")) });
const infos = (...docs: { name: string; text: string }[]) => parsePlans(docs);
const readyIds = (...docs: { name: string; text: string }[]) => readySlices(infos(...docs), false).map((row) => `${row.plan}:${row.slice.id}`);

describe("heading anchors", () => {
  it("lowercases, drops punctuation, and turns spaces into hyphens", () => {
    expect(headingAnchor("Slice 4 — A stale tab")).toBe("slice-4--a-stale-tab");
    expect(headingAnchor("Slice 2: Query commands")).toBe("slice-2-query-commands");
    expect(headingAnchor("Under_score (and) `code`")).toBe("under_score-and-code");
  });

  it("numbers repeated headings the way GitHub does", () => {
    const [info] = infos(doc("a.md", slice("Slice 1: Same", "proposed"), slice("Slice 1: Same", "proposed")));
    expect(info?.slices.map((s) => s.anchor)).toEqual(["slice-1-same", "slice-1-same-1"]);
  });
});

describe("parsePlans", () => {
  it("reads the plan state and each slice state with its fields", () => {
    const [info] = infos(
      doc(
        "a.md",
        slice("Slice 1: One", "proposed"),
        slice("Slice 2: Two", "authorized on Dec 11, 2026", "Depends on: Slice 1, [Other](b.md#slice-1-x)", "Gates: mockup review", "Parity: M12, K3", "Merge: on green"),
        slice("Slice 3: Three", "in progress"),
        slice("Slice 4: Four", "merged in #159 and #164"),
        slice("Slice 5: Five", "not kept"),
        slice("Slice 6: Six", "superseded by [Other](b.md#slice-1-x)"),
      ),
    );
    expect(info?.name).toBe("a.md");
    expect(info?.state).toBe("active");
    const [one, two, three, four, five, six] = info?.slices ?? [];
    expect(one).toMatchObject({ id: "1", ref: "a/1", heading: "Slice 1: One", anchor: "slice-1-one", state: "proposed", authorizedOn: null, prs: [], dependsOn: [], gates: null, parity: [], merge: null });
    expect(two).toMatchObject({
      state: "authorized",
      authorizedOn: "Dec 11, 2026",
      dependsOn: ["Slice 1", "[Other](b.md#slice-1-x)"],
      gates: "mockup review",
      parity: ["M12", "K3"],
      merge: "on green",
    });
    expect(three?.state).toBe("in progress");
    expect(four).toMatchObject({ state: "merged", prs: [159, 164] });
    expect(five?.state).toBe("not kept");
    expect(six?.state).toBe("superseded");
    expect(one?.line).toBe(7);
  });
});

describe("statusSlices", () => {
  const docs = [doc("a.md", slice("Slice 1: One", "merged in #1"), slice("Slice 2: Two", "proposed")), doc("b.md", slice("Slice 1: B", "proposed"))];

  it("lists every slice of every plan in file order", () => {
    expect(statusSlices(infos(...docs), undefined)?.map((row) => `${row.plan}:${row.slice.id}`)).toEqual(["a.md:1", "a.md:2", "b.md:1"]);
  });

  it("selects one slice by ref and returns undefined for an unknown ref", () => {
    expect(statusSlices(infos(...docs), "a/2")?.map((row) => row.slice.ref)).toEqual(["a/2"]);
    expect(statusSlices(infos(...docs), "a/9")).toBeUndefined();
    expect(statusSlices(infos(...docs), "c/1")).toBeUndefined();
  });

  it("filters by plan name with or without .md and returns undefined for an unknown plan", () => {
    expect(statusSlices(infos(...docs), "b")?.map((row) => row.plan)).toEqual(["b.md"]);
    expect(statusSlices(infos(...docs), "a.md")).toHaveLength(2);
    expect(statusSlices(infos(...docs), "nope")).toBeUndefined();
  });
});

describe("ready", () => {
  const auth = "authorized on Dec 11, 2026";

  it("includes an authorized slice with no dependencies", () => {
    expect(readyIds(doc("a.md", slice("Slice 1: One", auth)))).toEqual(["a.md:1"]);
  });

  it("requires a same-plan dependency to be merged", () => {
    const merged = doc("a.md", slice("Slice 1: One", "merged in #1"), slice("Slice 2: Two", auth, "Depends on: Slice 1"));
    const open = doc("a.md", slice("Slice 1: One", "in progress"), slice("Slice 2: Two", auth, "Depends on: Slice 1"));
    expect(readyIds(merged)).toEqual(["a.md:2"]);
    expect(readyIds(open)).toEqual([]);
  });

  it("resolves a cross-plan link by anchor", () => {
    const user = doc("a.md", slice("Slice 1: One", auth, "Depends on: [B one](b.md#slice-1-b)"));
    expect(readyIds(user, doc("b.md", slice("Slice 1: B", "merged in #4")))).toEqual(["a.md:1"]);
    expect(readyIds(user, doc("b.md", slice("Slice 1: B", "proposed")))).toEqual([]);
  });

  it("resolves a bare ref to a merged slice, in this or another plan", () => {
    const user = doc("a.md", slice("Slice 1: One", auth, "Depends on: b/1"), slice("Slice 2: Two", auth, "Depends on: a/3"), slice("Slice 3: Three", "merged in #2"));
    expect(readyIds(user, doc("b.md", slice("Slice 1: B", "merged in #4")))).toEqual(["a.md:1", "a.md:2"]);
    expect(readyIds(user, doc("b.md", slice("Slice 1: B", "proposed")))).toEqual(["a.md:2"]);
  });

  it("leaves a link without an anchor, an unknown anchor, and free text unresolved", () => {
    const b = doc("b.md", slice("Slice 1: B", "merged in #4"));
    for (const item of ["[B](b.md)", "[B](b.md#nope)", "the vendor confirms"]) {
      const user = doc("a.md", slice("Slice 1: One", auth, `Depends on: ${item}`));
      expect(readyIds(user, b)).toEqual([]);
    }
  });

  it("excludes a slice with gates", () => {
    expect(readyIds(doc("a.md", slice("Slice 1: One", auth, "Gates: mockup review")))).toEqual([]);
  });

  it("excludes states other than authorized", () => {
    for (const state of ["proposed", "in progress", "merged in #1", "not kept", "superseded by Slice 3"]) {
      expect(readyIds(doc("a.md", slice("Slice 1: One", state)))).toEqual([]);
    }
  });

  it("with all, lists authorized slices with their reasons and resolution", () => {
    const rows = readySlices(
      infos(
        doc("a.md", slice("Slice 1: One", "proposed"), slice("Slice 2: Two", auth, "Depends on: Slice 1, an external call", "Gates: review"), slice("Slice 3: Three", auth)),
      ),
      true,
    );
    expect(rows.map((row) => [row.slice.id, row.ready, row.reasons])).toEqual([
      ["2", false, ["gates: review", "waits on: Slice 1", "waits on: an external call"]],
      ["3", true, []],
    ]);
    expect(rows[0]?.dependsOn).toEqual([
      { text: "Slice 1", resolved: false },
      { text: "an external call", resolved: false },
    ]);
  });
});

describe("runQuery", () => {
  const index = "| Plan |\n| --- |\n| [A](plans/a.md) |\n| [B](plans/b.md) |\n";
  const docs = [
    doc("a.md", slice("Slice 1: One", "merged in #1"), slice("Slice 2: Two", "authorized on Dec 11, 2026", "Depends on: Slice 1, call the vendor", "Gates: review")),
    doc("b.md", slice("Slice 1: B", "authorized on Dec 11, 2026")),
  ];
  const run = (args: string[], plans = docs, indexText = index) => runQuery(args, indexText, plans);

  it("prints status lines, with gates and waits on", () => {
    const result = run(["status"]);
    expect(result.code).toBe(0);
    expect(result.stdout.split("\n")).toEqual([
      "a/1  merged in #1",
      "a/2  authorized on Dec 11, 2026  gates: review  waits on: call the vendor",
      "b/1  authorized on Dec 11, 2026",
    ]);
  });

  it("filters status by plan", () => {
    expect(run(["status", "b"]).stdout).toBe("b/1  authorized on Dec 11, 2026");
  });

  it("prints one slice for a ref, as text or JSON", () => {
    expect(run(["status", "a/2"]).stdout).toBe("a/2  authorized on Dec 11, 2026  gates: review  waits on: call the vendor");
    const rows: unknown = JSON.parse(run(["status", "a/1", "--json"]).stdout);
    expect(rows).toEqual([expect.objectContaining({ plan: "a.md", id: "1", ref: "a/1" })]);
  });

  it("resolves a filtered plan's cross-plan dependencies against all plans", () => {
    const plans = [doc("a.md", slice("Slice 1: One", "proposed", "Depends on: [B](b.md#slice-1-b)")), doc("b.md", slice("Slice 1: B", "merged in #4"))];
    expect(run(["status", "a"], plans, "| [A](plans/a.md) |\n| [B](plans/b.md) |\n").stdout).toBe("a/1  proposed");
  });

  it("prints JSON with the documented fields", () => {
    const rows: unknown = JSON.parse(run(["ready", "--all", "--json"]).stdout);
    expect(rows).toEqual([
      {
        plan: "a.md",
        id: "2",
        ref: "a/2",
        heading: "Slice 2: Two",
        anchor: "slice-2-two",
        path: "docs/plans/a.md",
        line: 11,
        state: "authorized",
        authorizedOn: "Dec 11, 2026",
        prs: [],
        dependsOn: [
          { text: "Slice 1", resolved: true },
          { text: "call the vendor", resolved: false },
        ],
        gates: "review",
        parity: [],
        merge: null,
        ready: false,
        reasons: ["gates: review", "waits on: call the vendor"],
      },
      expect.objectContaining({ plan: "b.md", ready: true, reasons: [] }),
    ]);
    const status: unknown = JSON.parse(run(["status", "--json"]).stdout);
    expect(status).toHaveLength(3);
    expect(JSON.stringify(status)).not.toContain('"ready"');
  });

  it("lists only ready slices, or says none are", () => {
    expect(run(["ready"]).stdout).toBe("b/1  authorized on Dec 11, 2026");
    const none = run(["ready"], [doc("a.md", slice("Slice 1: One", "proposed"))], "| [A](plans/a.md) |\n");
    expect(none).toMatchObject({ code: 0, stdout: "No slices are ready." });
    expect(run(["ready", "--json"], [doc("a.md", slice("Slice 1: One", "proposed"))], "| [A](plans/a.md) |\n").stdout).toBe("[]");
  });

  it("names the unknown plan or slice", () => {
    expect(run(["status", "a/9"]).stderr).toContain("Unknown slice: a/9.");
    expect(run(["status", "nope"]).stderr).toContain("Unknown plan: nope.");
  });

  it("prints usage and exits 2 for an unknown command, plan, or flag", () => {
    for (const args of [[], ["bogus"], ["status", "nope"], ["status", "a/9"], ["status", "--all"], ["ready", "a"], ["ready", "--bogus"]]) {
      const result = run(args);
      expect(result.code, args.join(" ")).toBe(2);
      expect(result.stderr).toContain("Usage:");
    }
  });

  it("refuses to answer when the plans fail the check", () => {
    const result = run(["status"], [doc("a.md", "## Slice 1: One\n\n- **Status:** Merged.\n")], "| [A](plans/a.md) |\n");
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("Run pnpm plans:check first");
    expect(result.stdout).toBe("");
  });
});
