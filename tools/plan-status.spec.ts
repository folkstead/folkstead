import { describe, expect, it } from "vitest";
import { checkPlanDocs, indexProblems, planProblems } from "./plan-status.ts";

const path = "docs/plans/x.md";
const names = new Set(["x.md", "other.md"]);
const plan = (body: string, status = "Status: active.") => `# Plan\n\n${status}\n\n${body}\n`;
const problems = (body: string) => planProblems(path, plan(body), names);

describe("plan status line", () => {
  it.each(["proposed", "active", "complete", "superseded"])("accepts %s followed by a period, semicolon, or the line end", (state) => {
    expect(planProblems(path, plan("", `Status: ${state}.`), names)).toEqual([]);
    expect(planProblems(path, plan("", `Status: ${state}; see below`), names)).toEqual([]);
    expect(planProblems(path, plan("", `Status: ${state}`), names)).toEqual([]);
  });

  it("rejects other words, capitals, and a state followed by more words", () => {
    for (const status of ["Status: Proposed.", "Status: proposed on Dec 12, 2026.", "Status: done."]) {
      const found = planProblems(path, plan("", status), names);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatch(/^docs\/plans\/x\.md:3: .*proposed \| active \| complete \| superseded/);
    }
  });

  it("requires the line within ten lines after the heading", () => {
    expect(planProblems(path, "# Plan\n\nNo status here.\n", names)).toEqual([expect.stringMatching(/^docs\/plans\/x\.md:1: .*Status:/)]);
    const late = `# Plan\n${"\n".repeat(10)}Status: active.\n`;
    expect(planProblems(path, late, names)).toHaveLength(1);
  });
});

describe("slice status lines", () => {
  it.each([
    "proposed.",
    "authorized on Dec 11, 2026.",
    "in progress.",
    "merged in #141.",
    "merged in #159 and #164.",
    "merged in #1, #2, and #3.",
    "not kept.",
    "superseded by [Other](other.md#a).",
    "superseded by Slice 4 of the other plan.",
  ])("accepts %s", (status) => {
    expect(problems(`## Slice 1: One\n\nStatus: ${status}\n`)).toEqual([]);
  });

  it("accepts free text after the state and fields", () => {
    expect(problems("## Slice 1: One\n\nStatus: merged in #2. Followed up in Slice 2. Gates: not a field here.\n")).toEqual([]);
  });

  it("rejects an unknown or misspelled state and names the slice and expected format", () => {
    for (const status of ["Merged in #2.", "implemented in #2.", "proposed", "authorized on December 11, 2026.", "authorized on Dec 11 2026."]) {
      const found = problems(`## Slice 7: Seven\n\nStatus: ${status}\n`);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatch(/^docs\/plans\/x\.md:7: /);
      expect(found[0]).toContain('"7"');
      expect(found[0]).toContain(
        "Expected: Status: <proposed | authorized on Mon D, YYYY | in progress | merged in #N | not kept | superseded by …>.[ Depends on: ….][ Gates: ….][ Parity: ….]",
      );
    }
  });

  it("rejects a merged slice with no PR", () => {
    const found = problems("## Slice 1: One\n\nStatus: merged.\n");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/merged.*PR/);
  });

  it("rejects superseded with nothing named", () => {
    expect(problems("## Slice 1: One\n\nStatus: superseded by .\n")).toHaveLength(1);
  });

  it("joins a wrapped status paragraph", () => {
    expect(problems("## Slice 1: One\n\nStatus: authorized on Dec 11,\n2026. Gates: mockup\nreview.\n")).toEqual([]);
  });

  it("reads fields in any order and values with commas and links", () => {
    expect(
      problems(
        "## Slice 1: One\n\nStatus: proposed.\n\n## Slice 2: Two\n\nStatus: proposed. Parity: M12, H5 and AD1. Gates: a decision, then a [mockup](other.md#m). Depends on: Slice 1.\n",
      ),
    ).toEqual([]);
  });

  it("rejects a field given twice", () => {
    const found = problems("## Slice 1: One\n\nStatus: proposed. Gates: a. Gates: b.\n");
    expect(found).toHaveLength(1);
    expect(found[0]).toContain("Gates");
  });

  it("rejects a field without a closing period", () => {
    expect(problems("## Slice 1: One\n\nStatus: proposed. Gates: a decision\n")).toHaveLength(1);
  });

  it("rejects Parity items that are not row ids", () => {
    const found = problems("## Slice 1: One\n\nStatus: proposed. Parity: M12, twelve.\n");
    expect(found).toHaveLength(1);
    expect(found[0]).toContain("twelve");
  });
});

describe("slice headings", () => {
  it.each(["## Slice 3: Decline reason", "## 9. Welcome buddies", "### Slice P2a — Usual times", "## 4a. Photos"])("requires a status after %s", (heading) => {
    const found = problems(`${heading}\n\nSome text.\n`);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^docs\/plans\/x\.md:5: /);
    expect(found[0]).toContain("Expected: Status:");
  });

  it("treats any H2 or H3 with a status line as a slice, and ignores other headings", () => {
    expect(problems("## Background\n\nText.\n\n#### Slice 9: not a slice section\n\nText.\n")).toEqual([]);
    const found = problems("## Pilot\n\nStatus: nonsense.\n");
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('"Pilot"');
  });
});

describe("dependencies", () => {
  const slices = "## Slice 1: One\n\nStatus: proposed.\n\n## 2. Two\n\nStatus: proposed.\n\n";

  it("accepts slices of the same plan, plan links, and free text", () => {
    expect(
      problems(`${slices}### Slice P2a — Three\n\nStatus: proposed. Depends on: Slice 1, Slice 2, and Slice P2a, [Other plan](other.md#anchor), the CI run finishing.\n`),
    ).toEqual([]);
  });

  it("does not split inside a link", () => {
    expect(problems(`${slices}## Slice 3: Three\n\nStatus: proposed. Depends on: [Chat, and more](other.md).\n`)).toEqual([]);
  });

  it("rejects an unknown slice", () => {
    const found = problems(`${slices}## Slice 3: Three\n\nStatus: proposed. Depends on: Slice 8.\n`);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^docs\/plans\/x\.md:\d+: .*"3".*Slice 8/);
  });

  it("rejects a link to a missing plan file", () => {
    const found = problems(`${slices}## Slice 3: Three\n\nStatus: proposed. Depends on: [Gone](gone.md#a).\n`);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain("gone.md");
  });
});

describe("status tables", () => {
  it("rejects a table with a Status column", () => {
    const found = problems("| Slice | Status |\n| --- | --- |\n| 1 | Proposed |\n");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^docs\/plans\/x\.md:5: .*no longer carry slice tables.*Status line/);
  });

  it("accepts tables without a Status column", () => {
    expect(problems("| Slice | Status quo |\n| --- | --- |\n| 1 | a |\n")).toEqual([]);
  });
});

describe("fenced code", () => {
  it("ignores headings, status lines, and tables inside fences", () => {
    const body = "```\n## Slice 1: Example\n\nStatus: bogus.\n\n| A | Status |\n| - | - |\n```\n\n~~~md\n## 9. Example\n~~~\n";
    expect(problems(body)).toEqual([]);
  });
});

describe("planning index", () => {
  const row = (name: string) => `| [${name}](plans/${name}.md#top) | Read when |`;
  const index = (...rows: string[]) => `# Index\n\n| Document | Read when |\n| --- | --- |\n${rows.join("\n")}\n`;
  const files = new Set(["a.md", "b.md"]);

  it("accepts one row per plan file", () => {
    expect(indexProblems("docs/plans.md", index(row("a"), row("b")), files)).toEqual([]);
  });

  it("reports a plan without a row, a duplicate row, and a row without a file", () => {
    const found = indexProblems("docs/plans.md", index(row("a"), row("a"), row("c")), files);
    expect(found).toHaveLength(3);
    expect(found.join("\n")).toMatch(/docs\/plans\.md:6: .*a\.md.*more than one row/);
    expect(found.join("\n")).toMatch(/docs\/plans\.md:7: .*c\.md.*does not exist/);
    expect(found.join("\n")).toMatch(/docs\/plans\.md:1: .*b\.md.*no row/);
  });

  it("ignores links outside table rows and inside fences", () => {
    const text = `${index(row("a"), row("b"))}\nSee [a](plans/a.md).\n\n\`\`\`\n| [z](plans/z.md) |\n\`\`\`\n`;
    expect(indexProblems("docs/plans.md", text, files)).toEqual([]);
  });
});

describe("checkPlanDocs", () => {
  it("combines index and plan problems and counts what it read", () => {
    const result = checkPlanDocs(
      "# Index\n\n| Document | Read when |\n| --- | --- |\n| [x](plans/x.md) | r |\n",
      [{ name: "x.md", text: plan("## Slice 1: One\n\nStatus: proposed.\n") }],
    );
    expect(result).toEqual({ problems: [], plans: 1, slices: 1 });
    expect(checkPlanDocs("# Index\n", [{ name: "x.md", text: "# P\n" }]).problems).toHaveLength(2);
  });
});
