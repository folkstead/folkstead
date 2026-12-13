import { describe, expect, it } from "vitest";
import { checkPlanDocs, indexProblems, planProblems } from "./plan-status.ts";

const path = "docs/plans/x.md";
const names = new Set(["x.md", "other.md"]);
const plan = (body: string, status = "**Status:** active") => `# Plan\n\n${status}\n\n${body}\n`;
const problems = (body: string) => planProblems(path, plan(body), names);
/** A slice section whose field list holds the given items, each without its leading "- **" marker syntax. */
const section = (title: string, ...items: string[]) => `## ${title}\n\n${items.map((item) => `- **${item.replace(": ", ":** ")}`).join("\n")}\n`;
const FORMAT = "Expected a field list directly under the heading: - **Status:**";

describe("plan status line", () => {
  it.each(["proposed", "active", "complete", "superseded"])("accepts %s alone on the line", (state) => {
    expect(planProblems(path, plan("", `**Status:** ${state}`), names)).toEqual([]);
  });

  it("accepts an explanation in its own paragraph", () => {
    expect(planProblems(path, plan("", "**Status:** active\n\nProposed on Dec 12, 2026."), names)).toEqual([]);
  });

  it("rejects other words, capitals, trailing text, and a period", () => {
    for (const status of ["**Status:** Proposed", "**Status:** proposed on Dec 12, 2026", "**Status:** done", "**Status:** active.", "**Status:** active; see below"]) {
      const found = planProblems(path, plan("", status), names);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatch(/^docs\/plans\/x\.md:3: .*proposed \| active \| complete \| superseded/);
    }
  });

  it("rejects the old Status line and shows the new form", () => {
    const found = planProblems(path, plan("", "Status: active. Some explanation."), names);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^docs\/plans\/x\.md:3: .*old Status line.*\*\*Status:\*\* <proposed/);
  });

  it("requires the line within ten lines after the heading", () => {
    expect(planProblems(path, "# Plan\n\nNo status here.\n", names)).toEqual([expect.stringMatching(/^docs\/plans\/x\.md:1: .*Status:/)]);
    const late = `# Plan\n${"\n".repeat(10)}**Status:** active\n`;
    expect(planProblems(path, late, names)).toHaveLength(1);
  });
});

describe("slice field lists", () => {
  it.each([
    "proposed",
    "authorized on Dec 11, 2026",
    "in progress",
    "merged in #141",
    "merged in #159 and #164",
    "merged in #1, #2, and #3",
    "not kept",
    "superseded by [Other](other.md#a)",
    "superseded by Slice 4 of the other plan",
  ])("accepts %s", (status) => {
    expect(problems(section("Slice 1: One", `Status: ${status}`))).toEqual([]);
  });

  it("accepts prose in its own paragraph after the list", () => {
    expect(problems(`${section("Slice 1: One", "Status: merged in #2")}\nFollowed up in Slice 2. Gates: not a field here.\n`)).toEqual([]);
  });

  it("rejects an unknown or misspelled state and names the slice and expected format", () => {
    for (const status of ["Merged in #2", "implemented in #2", "proposed.", "authorized on December 11, 2026", "authorized on Dec 11 2026", "authorized on Dec 11, 2026."]) {
      const found = problems(section("Slice 7: Seven", `Status: ${status}`));
      expect(found).toHaveLength(1);
      expect(found[0]).toMatch(/^docs\/plans\/x\.md:7: /);
      expect(found[0]).toContain('"7"');
      expect(found[0]).toContain(FORMAT);
    }
  });

  it("rejects a merged slice with no PR", () => {
    const found = problems(section("Slice 1: One", "Status: merged"));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/merged.*PR/);
  });

  it("rejects superseded with nothing named", () => {
    expect(problems("## Slice 1: One\n\n- **Status:** superseded by \n")).toHaveLength(1);
  });

  it("rejects the old Status line and shows the new form", () => {
    for (const status of ["Status: proposed.", "Status: proposed. Gates: a decision."]) {
      const found = problems(`## Slice 3: Three\n\n${status}\n`);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatch(/^docs\/plans\/x\.md:7: .*"3".*old Status line/);
      expect(found[0]).toContain(FORMAT);
    }
  });

  it("reads fields in any order, with commas, links, and periods in values", () => {
    expect(
      problems(
        `${section("Slice 1: One", "Status: proposed")}\n${section("Slice 2: Two", "Status: proposed", "Parity: M12, H5 and AD1", "Gates: a decision, then a [mockup](other.md#m). v1.2 ships first", "Depends on: Slice 1")}`,
      ),
    ).toEqual([]);
  });

  it("joins indented continuation lines onto their item", () => {
    const wrapped = "## Slice 1: One\n\n- **Status:** proposed\n- **Depends on:** [Other plan](other.md#a),\n  [Another](other.md#b)\n- **Gates:** mockup\n  review\n";
    expect(problems(wrapped)).toEqual([]);
    expect(problems(wrapped.replace("other.md#b", "gone.md#b"))).toEqual([expect.stringContaining("gone.md")]);
  });

  it("accepts a Merge policy of on green or after testing, and nothing else", () => {
    expect(problems(section("Slice 1: One", "Status: authorized on Dec 13, 2026", "Merge: on green"))).toEqual([]);
    expect(problems(section("Slice 1: One", "Status: proposed", "Merge: after testing", "Depends on: Slice 1"))).toEqual([]);
    const found = problems(section("Slice 1: One", "Status: proposed", "Merge: when ready"));
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('Merge must be "on green" or "after testing"');
  });

  it("rejects a field given twice", () => {
    const found = problems(section("Slice 1: One", "Status: proposed", "Gates: a", "Gates: b"));
    expect(found).toHaveLength(1);
    expect(found[0]).toContain("Gates");
  });

  it("rejects an unknown field and an item that is not a field", () => {
    const unknown = problems(section("Slice 1: One", "Status: proposed", "Owner: me"));
    expect(unknown).toHaveLength(1);
    expect(unknown[0]).toContain("Owner");
    const other = problems("## Slice 1: One\n\n- **Status:** proposed\n- something else\n");
    expect(other).toHaveLength(1);
    expect(other[0]).toContain("something else");
  });

  it("rejects an empty field and a Status that is not first", () => {
    expect(problems("## Slice 1: One\n\n- **Status:** proposed\n- **Gates:**\n")).toHaveLength(1);
    expect(problems("## Slice 1: One\n\n- **Status:** proposed\n- **Status:** proposed\n")).toHaveLength(1);
  });

  it("rejects prose directly after the list, with no blank line", () => {
    const found = problems("## Slice 1: One\n\n- **Status:** proposed\nSome prose.\n");
    expect(found).toHaveLength(1);
    expect(found[0]).toContain("blank line");
  });

  it.each(["- scope item", "* scope item", "+ scope item", "1. scope item"])("rejects a list right after the field list: %s", (item) => {
    const found = problems(`## Slice 1: One\n\n- **Status:** proposed\n\n${item}\n`);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain("lead-in");
  });

  it("accepts a lead-in sentence before a list", () => {
    expect(problems("## Slice 1: One\n\n- **Status:** proposed\n\nThe slice covers:\n\n- scope item\n")).toEqual([]);
  });

  it("rejects Parity items that are not row ids", () => {
    const found = problems(section("Slice 1: One", "Status: proposed", "Parity: M12, twelve"));
    expect(found).toHaveLength(1);
    expect(found[0]).toContain("twelve");
  });
});

describe("slice headings", () => {
  it.each(["## Slice 3: Decline reason", "## 9. Welcome buddies", "### Slice P — Usual times", "## 4a. Photos"])("requires a status after %s", (heading) => {
    const found = problems(`${heading}\n\nSome text.\n`);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^docs\/plans\/x\.md:5: /);
    expect(found[0]).toContain(FORMAT);
  });

  it("treats any H2 or H3 with a status item as a slice, and ignores other headings", () => {
    expect(problems("## Background\n\nText.\n\n#### Slice 9: not a slice section\n\nText.\n")).toEqual([]);
    const found = problems("## Pilot\n\n- **Status:** nonsense\n");
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('"Pilot"');
  });
});

describe("slice ids", () => {
  it.each(["Pilot", "Slice Alpha: Two", "Slice P2a — Three", "Slice 1.2: Odd", "Message bubbles"])("rejects a status list under %s with no valid id", (title) => {
    const found = problems(section(title, "Status: proposed"));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^docs\/plans\/x\.md:7: /);
    expect(found[0]).toContain(`Slice "${title}" needs an id`);
    expect(found[0]).toContain("Slices are never renumbered.");
  });

  it.each(["Slice 3: Three", "Slice 3a: Three", "4. Four", "4b. Four", "Slice A: Letter", "Slice Pa — Letters"])("accepts %s", (title) => {
    expect(problems(section(title, "Status: proposed"))).toEqual([]);
  });

  it("rejects a repeated id and names both lines", () => {
    const found = problems(`${section("Slice 1: One", "Status: proposed")}\n${section("1. Again", "Status: proposed")}`);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^docs\/plans\/x\.md:11: Slice id "1" is already used by the slice at line 7\./);
  });
});

describe("dependencies", () => {
  const slices = `${section("Slice 1: One", "Status: proposed")}\n${section("2. Two", "Status: proposed")}\n`;

  it("accepts slices of the same plan, plan links, and free text", () => {
    expect(
      problems(`${slices}${section("Slice P — Three", "Status: proposed", "Depends on: Slice 1, Slice 2, and Slice P, [Other plan](other.md#anchor), the CI run finishing").replace("## ", "### ")}`),
    ).toEqual([]);
  });

  it("does not split inside a link", () => {
    expect(problems(`${slices}${section("Slice 3: Three", "Status: proposed", "Depends on: [Chat, and more](other.md)")}`)).toEqual([]);
  });

  it("rejects an unknown slice", () => {
    const found = problems(`${slices}${section("Slice 3: Three", "Status: proposed", "Depends on: Slice 8")}`);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^docs\/plans\/x\.md:\d+: .*"3".*Slice 8/);
  });

  it("rejects a link to a missing plan file", () => {
    const found = problems(`${slices}${section("Slice 3: Three", "Status: proposed", "Depends on: [Gone](gone.md#a)")}`);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain("gone.md");
  });
});

describe("ref dependencies", () => {
  const docs = (item: string) => [
    { name: "x.md", text: plan(`${section("Slice 1: One", "Status: proposed", `Depends on: ${item}`)}`) },
    { name: "other.md", text: plan(section("Slice 2: Two", "Status: proposed")) },
  ];
  const index = "| [x](plans/x.md) |\n| [other](plans/other.md) |\n";

  it("accepts a bare ref to an existing slice and free text with a slash", () => {
    expect(checkPlanDocs(index, docs("other/2")).problems).toEqual([]);
    expect(checkPlanDocs(index, docs("either/or")).problems).toEqual([]);
  });

  it("rejects a bare ref to a missing slice of a known plan", () => {
    const found = checkPlanDocs(index, docs("other/9")).problems;
    expect(found).toHaveLength(1);
    expect(found[0]).toContain("other/9");
  });
});

describe("status tables", () => {
  it("rejects a table with a Status column", () => {
    const found = problems("| Slice | Status |\n| --- | --- |\n| 1 | Proposed |\n");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^docs\/plans\/x\.md:5: .*no longer carry slice tables.*Status item/);
  });

  it("accepts tables without a Status column", () => {
    expect(problems("| Slice | Status quo |\n| --- | --- |\n| 1 | a |\n")).toEqual([]);
  });
});

describe("fenced code", () => {
  it("ignores headings, status lines, and tables inside fences", () => {
    const body = "```\n## Slice 1: Example\n\n- **Status:** bogus\n\n| A | Status |\n| - | - |\n```\n\n~~~md\n## 9. Example\n~~~\n";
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
      [{ name: "x.md", text: plan("## Slice 1: One\n\n- **Status:** proposed\n") }],
    );
    expect(result).toEqual({ problems: [], plans: 1, slices: 1 });
    expect(checkPlanDocs("# Index\n", [{ name: "x.md", text: "# P\n" }]).problems).toHaveLength(2);
  });
});
