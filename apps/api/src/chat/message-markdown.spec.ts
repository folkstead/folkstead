import { describe, expect, it } from "vitest";
import type { Nodes, Root } from "mdast";
import { messagePlainText, parseMessageMarkdown } from "../../../../libs/contracts/src/message-markdown.js";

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
