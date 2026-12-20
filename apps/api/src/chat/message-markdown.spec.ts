import { describe, expect, it } from "vitest";
import type { Nodes, Root } from "mdast";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { mentionCandidates, messageFirstLine, messagePlainText, parseMessageMarkdown, remarkMessageMarkdown, remarkMessageMentions } from "../../../../libs/contracts/src/message-markdown.js";
import type { MessageMention } from "../../../../libs/contracts/src/mention.js";

function types(node: Nodes, found = new Set<string>()): Set<string> {
  found.add(node.type);
  if ("children" in node) for (const child of node.children) types(child, found);
  return found;
}

function all(node: Nodes, type: string, found: Nodes[] = []): Nodes[] {
  if (node.type === type) found.push(node);
  if ("children" in node) for (const child of node.children) all(child, type, found);
  return found;
}

function parsed(body: string): Root {
  return parseMessageMarkdown(body);
}

describe("parseMessageMarkdown", () => {
  it.each([
    ["**b**", "strong"],
    ["_i_", "emphasis"],
    ["~~s~~", "delete"],
    ["`c`", "inlineCode"],
    ["```\ncode\n```", "code"],
    ["> q", "blockquote"],
    ["- a\n- b", "list"],
    ["1. a\n2. b", "list"],
    ["[a](https://example.com)", "link"],
    ["![a](https://example.com/a.png)", "image"],
    ["# Title", "heading"],
    ["---", "thematicBreak"],
  ])("parses %j as %s", (body, type) => {
    expect(types(parsed(body)).has(type)).toBe(true);
  });

  it("turns raw HTML into literal text", () => {
    const tree = parsed("hi <b>there</b>\n\n<script>alert(1)</script>");
    expect(types(tree).has("html")).toBe(false);
    expect(messagePlainText("hi <b>there</b>")).toBe("hi <b>there</b>");
    expect(messagePlainText("<script>alert(1)</script>")).toBe("<script>alert(1)</script>");
    expect(all(tree, "text").map((node) => (node.type === "text" ? node.value : "")).join("")).toContain("<script>alert(1)</script>");
  });

  it("keeps source positions", () => {
    const tree = parsed("a **b** c");
    const strong = all(tree, "strong")[0];
    expect(strong?.position?.start.offset).toBe(2);
    expect(strong?.position?.end.offset).toBe(7);
    const html = all(parsed("x <b>y"), "text");
    expect(html.every((node) => node.position !== undefined)).toBe(true);
  });

  it("links bare addresses", () => {
    const urls = (body: string) => all(parsed(body), "link").map((node) => (node.type === "link" ? node.url : ""));
    expect(urls("see https://example.com/a?b=1 now")).toEqual(["https://example.com/a?b=1"]);
    expect(urls("see www.example.com now")).toEqual(["http://www.example.com"]);
    expect(urls("mail a@example.com")).toEqual(["mailto:a@example.com"]);
  });

  it("leaves a single tilde, tables, and task lists as text", () => {
    expect(types(parsed("~5 people and ~6")).has("delete")).toBe(false);
    expect(messagePlainText("~5 people and ~6")).toBe("~5 people and ~6");
    const table = parsed("| a | b |\n| - | - |\n| 1 | 2 |");
    expect(types(table).has("table")).toBe(false);
    expect(types(parsed("- [ ] todo")).has("listItem")).toBe(true);
    expect(messagePlainText("- [ ] todo")).toBe("[ ] todo");
  });
});

describe("messageFirstLine", () => {
  it.each([
    ["One line", "One line"],
    ["\n\n**First** line\nsecond line", "First line"],
    ["First  \nhard break", "First"],
    ["# Title\n\nBody", "Title"],
    ["- one\n- two", "one"],
    ["```\ncode\nmore\n```", "code"],
    ["![](https://example.com/p.png)", "![](https://example.com/p.png)"],
  ])("reads %j as %j", (body, expected) => {
    expect(messageFirstLine(body, 80)).toBe(expected);
  });

  it("cuts a long line after flattening", () => {
    expect(messageFirstLine("**" + "a".repeat(90) + "**", 80)).toBe("a".repeat(80));
  });
});

describe("messagePlainText", () => {
  it.each([
    ["**bold** and _soft_ and ~~gone~~", "bold and soft and gone"],
    ["a `code` b", "a code b"],
    ["```ts\nconst x = 1;\n```", "const x = 1;"],
    ["> quoted\n\nreply", "quoted reply"],
    ["- one\n- two\n\n1. three", "one two three"],
    ["[label](https://example.com/secret)", "label"],
    ["![alt text](https://example.com/a.png)", "alt text"],
    ["![](https://example.com/a.png)", ""],
    ["# Heading\n\ntext", "Heading text"],
    ["**[x _y_](https://example.com)**.", "x y."],
    ["- a\n  > b `c`\n- d", "a b c d"],
    ["line one\nline two", "line one line two"],
    ["a  \n\n\n   b", "a b"],
    ["one\\\ntwo", "one two"],
    ["first\n\nsecond", "first second"],
    ["plain text stays", "plain text stays"],
  ])("flattens %j", (body, expected) => {
    expect(messagePlainText(body)).toBe(expected);
  });
});

describe("mentionCandidates", () => {
  it.each([
    ["@Ana hello", [{ start: 0, following: "Ana hello" }]],
    ["hi @Ana Lopez, ok", [{ start: 3, following: "Ana Lopez, ok" }]],
    ["(@Ana) and [@Bo]", [{ start: 1, following: "Ana) and [@Bo]" }, { start: 12, following: "Bo]" }]],
    ["say \"@Ana\" or '@Bo'", [{ start: 5, following: "Ana\" or '@Bo'" }, { start: 15, following: "Bo'" }]],
    ["line\n@Ana", [{ start: 5, following: "Ana" }]],
    ["> @Ana\n\n- @Bo", [{ start: 2, following: "Ana" }, { start: 10, following: "Bo" }]],
    ["# @Ana", [{ start: 2, following: "Ana" }]],
    ["**@Ana** and _@Bo_ and ~~@Cy~~", [{ start: 2, following: "Ana" }, { start: 14, following: "Bo" }, { start: 25, following: "Cy" }]],
    ["hi **there @Ana**", [{ start: 11, following: "Ana" }]],
    ["@@Ana", [{ start: 0, following: "@Ana" }]],
    ["@", [{ start: 0, following: "" }]],
  ])("finds candidates in %j", (body, expected) => {
    expect(mentionCandidates(body)).toEqual(expected);
  });

  it.each([
    ["a@Ana"],
    ["word@Ana"],
    ["user@example.com"],
    ["mail a@example.com now"],
    ["`@Ana`"],
    ["say `@everyone` now"],
    ["```\n@Ana\n```"],
    ["[@Ana](https://example.com)"],
    ["[see](https://example.com/@Ana)"],
    ["https://example.com/@Ana"],
    ["www.example.com/@Ana"],
    ["![@Ana](https://example.com/a.png)"],
    ["no mention here"],
  ])("finds nothing in %j", (body) => {
    expect(mentionCandidates(body)).toEqual([]);
  });

  it("skips text whose source differs from its value, so an offset never shifts", () => {
    expect(mentionCandidates("5 \\* 3 @Ana")).toEqual([]);
    expect(mentionCandidates("fish &amp; chips @Ana")).toEqual([]);
    // A later paragraph is unaffected by an escape in an earlier one.
    expect(mentionCandidates("5 \\* 3\n\n@Ana")).toEqual([{ start: 8, following: "Ana" }]);
  });

  it("returns offsets into the body it was given", () => {
    const body = "**bold** then @Ana Lopez";
    const [hit] = mentionCandidates(body);
    expect(hit && body.slice(hit.start, hit.start + 4)).toBe("@Ana");
  });
});

describe("remarkMessageMentions", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  function run(body: string, mentions: readonly MessageMention[]): Root {
    const pipeline = unified().use(remarkParse).use(remarkMessageMarkdown).use(remarkMessageMentions, mentions);
    return pipeline.runSync(pipeline.parse(body), body);
  }
  const inline = (tree: Root) => {
    const paragraph = tree.children[0];
    return paragraph?.type === "paragraph" ? paragraph.children : [];
  };

  it("replaces a span with the member's current name in a bold node", () => {
    const children = inline(run("hi @Ana Lopez, ok", [{ start: 3, end: 13, memberId: id, displayName: "Annalise" }]));
    expect(children.map((child) => child.type)).toEqual(["text", "strong", "text"]);
    expect(children[0]).toMatchObject({ value: "hi " });
    expect(children[2]).toMatchObject({ value: ", ok" });
    expect(children[1]).toMatchObject({
      type: "strong", data: { hProperties: { className: ["message-mention"] } }, children: [{ type: "text", value: "@Annalise" }],
    });
  });

  it("renders everyone as @everyone and leaves no empty text", () => {
    const children = inline(run("@everyone", [{ start: 0, end: 9, memberId: null, displayName: "everyone" }]));
    expect(children.map((child) => child.type)).toEqual(["strong"]);
    expect(children[0]).toMatchObject({ children: [{ value: "@everyone" }] });
  });

  it("splits one text node at several spans, given in any order", () => {
    const children = inline(run("@Ana and @Bo!", [
      { start: 9, end: 12, memberId: id, displayName: "Bo" }, { start: 0, end: 4, memberId: id, displayName: "Ana" },
    ]));
    expect(children.map((child) => (child.type === "text" ? child.value : child.type))).toEqual(["strong", " and ", "strong", "!"]);
  });

  it("works inside bold text", () => {
    const tree = run("**hi @Ana**", [{ start: 5, end: 9, memberId: id, displayName: "Ana" }]);
    expect(all(tree, "strong").map((node) => (node.type === "strong" ? node.children.length : 0))).toEqual([2, 1]);
  });

  it("leaves code, links, and text whose source differs from its value alone", () => {
    for (const [body, start] of [["`@Ana`", 1], ["[@Ana](https://example.com)", 1], ["5 \\* @Ana", 5]] as const) {
      const tree = run(body, [{ start, end: start + 4, memberId: id, displayName: "Ana" }]);
      expect(types(tree).has("strong")).toBe(false);
    }
  });

  it("ignores a span that does not lie inside one text node", () => {
    const tree = run("hi **@Ana** x", [{ start: 3, end: 11, memberId: id, displayName: "Ana" }]);
    expect(all(tree, "strong")).toHaveLength(1);
    expect(all(tree, "strong")[0]).toMatchObject({ children: [{ type: "text", value: "@Ana" }] });
    expect(all(tree, "strong")[0]).not.toHaveProperty("data");
  });
});
