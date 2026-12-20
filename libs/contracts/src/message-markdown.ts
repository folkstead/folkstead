import remarkParse from "remark-parse";
import { gfmAutolinkLiteralFromMarkdown } from "mdast-util-gfm-autolink-literal";
import { gfmStrikethroughFromMarkdown } from "mdast-util-gfm-strikethrough";
import { gfmAutolinkLiteral } from "micromark-extension-gfm-autolink-literal";
import { gfmStrikethrough } from "micromark-extension-gfm-strikethrough";
import type { Nodes, Parents, Root, Strong, Text } from "mdast";
import { unified } from "unified";
import type { Plugin } from "unified";
import { everyoneMention } from "./mention.js";
import type { MessageMention } from "./mention.js";

// One parser for every place a message body is understood: the web renderer,
// plain-text summaries, and (later) mention detection. Only the extensions
// listed here are on, so tables, footnotes, and task lists stay plain text.
export const remarkMessageMarkdown: Plugin<[], Root> = function remarkMessageMarkdown() {
  const data = this.data();
  const micromarkExtensions = data.micromarkExtensions ?? [];
  const fromMarkdownExtensions = data.fromMarkdownExtensions ?? [];
  data.micromarkExtensions = [
    ...micromarkExtensions,
    gfmAutolinkLiteral(),
    // Two tildes only, so "~5 people" stays as typed.
    gfmStrikethrough({ singleTilde: false }),
  ];
  data.fromMarkdownExtensions = [...fromMarkdownExtensions, gfmAutolinkLiteralFromMarkdown(), gfmStrikethroughFromMarkdown()];
  return literalHtml;
};

const blockContainers = new Set<string>(["root", "blockquote", "listItem"]);

// Raw HTML is shown exactly as typed: never rendered, never dropped.
function literalHtml(tree: Root): void {
  const visit = (parent: Parents): void => {
    parent.children = parent.children.map((child): (typeof parent.children)[number] => {
      if (child.type === "html") {
        const text = { type: "text" as const, value: child.value, ...(child.position ? { position: child.position } : {}) };
        if (blockContainers.has(parent.type)) {
          return { type: "paragraph", children: [text], ...(child.position ? { position: child.position } : {}) };
        }
        return text;
      }
      if ("children" in child) visit(child);
      return child;
    });
  };
  visit(tree);
}

const processor = unified().use(remarkParse).use(remarkMessageMarkdown);

export function parseMessageMarkdown(body: string): Root {
  return processor.runSync(processor.parse(body));
}

/** `gap` stands between blocks and for a line break. */
function plainText(node: Nodes, gap: " " | "\n"): string {
  const flatten = (child: Nodes) => plainText(child, gap);
  switch (node.type) {
    case "text":
    case "inlineCode":
    case "code":
      return node.value;
    case "image":
    case "imageReference":
      return node.alt ?? "";
    case "break":
      return gap;
    case "root":
    case "blockquote":
    case "list":
    case "listItem":
      return node.children.map(flatten).join(gap);
    default:
      return "children" in node ? node.children.map(flatten).join("") : "";
  }
}

// Inline runs join with no gap; only block containers join with spaces.
export function messagePlainText(body: string): string {
  return plainText(parseMessageMarkdown(body), " ").replace(/\s+/gu, " ").trim();
}

// A summary of a message: flattened first, then cut, so a cut never leaves half
// a marker. A body with no readable text (an image with no alt) keeps its raw
// start so a summary is never empty.
export function messageExcerpt(body: string, length: number): string {
  return messagePlainText(body).slice(0, length) || body.slice(0, length);
}

/** The first line of a message that has words, as plain text, for a one-line preview. */
export function messageFirstLine(body: string, length: number): string {
  const lines = plainText(parseMessageMarkdown(body), "\n").split("\n").map((line) => line.replace(/\s+/gu, " ").trim());
  return (lines.find(Boolean) ?? body).slice(0, length);
}

// A text node whose source slice is exactly its value: no escape, entity, or trimmed space inside, so a position
// in the value is a position in the body.
function literalSpan(node: Text, body: string): { start: number; end: number } | null {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (start === undefined || end === undefined || body.slice(start, end) !== node.value) return null;
  return { start, end };
}

const mentionOpeners = new Set(["(", "[", "{", "\"", "'", "“", "‘", "«"]);
const formattingMarkers = /^[*_~]+$/u;
const formatting = new Set<string>(["strong", "emphasis", "delete"]);

// A mention starts a word: at the start of the body, or after a space, an opening bracket, or an opening quote.
function opensMention(character: string) {
  return character === "" || /\s/u.test(character) || mentionOpeners.has(character);
}

export interface MentionCandidate {
  /** Offset of the "@" in the body that was parsed. */
  start: number;
  /** The rest of the text node after the "@", where a member's name would be matched. */
  following: string;
}

// Every "@" that may begin a mention. Inline code and code blocks are not text nodes and links are skipped, so a
// mention is never found inside them. Text with an escape or entity before the "@" in the same node is skipped:
// offsets into it would not be offsets into the body. An "@" that opens bold or italic text counts as at the start
// of that text, so `**@Ana**` finds Ana.
export function mentionCandidates(body: string): MentionCandidate[] {
  const found: MentionCandidate[] = [];
  const visit = (parent: Parents, anchor: number | null): void => {
    parent.children.forEach((child, index) => {
      if (child.type === "link" || child.type === "linkReference") return;
      if (child.type === "text") {
        const span = literalSpan(child, body);
        if (!span) return;
        const lead = anchor !== null && index === 0 && opensMention(body.charAt(anchor - 1)) && formattingMarkers.test(body.slice(anchor, span.start));
        for (let at = child.value.indexOf("@"); at !== -1; at = child.value.indexOf("@", at + 1)) {
          const before = at === 0 ? body.charAt(span.start - 1) : child.value.charAt(at - 1);
          if (opensMention(before) || (at === 0 && lead)) found.push({ start: span.start + at, following: child.value.slice(at + 1) });
        }
        return;
      }
      if (!("children" in child)) return;
      const own = child.position?.start.offset;
      visit(child, formatting.has(child.type) && own !== undefined ? (index === 0 && anchor !== null ? anchor : own) : null);
    });
  };
  visit(parseMessageMarkdown(body), null);
  return found;
}

const mentionClass = "message-mention";

function mentionNode(mention: MessageMention): Strong {
  return {
    type: "strong",
    data: { hProperties: { className: [mentionClass] } },
    children: [{ type: "text", value: `@${mention.memberId === null ? everyoneMention : mention.displayName}` }],
  };
}

// Splits text at saved mention spans. A span applies only when it lies inside one text node whose source is
// its value, so a body that no longer matches what was saved, or a span in code or a link, stays as typed.
export function applyMessageMentions(tree: Root, body: string, mentions: readonly MessageMention[]): void {
  const spans = [...mentions].sort((a, b) => a.start - b.start);
  if (spans.length === 0) return;
  const visit = (parent: Parents): void => {
    parent.children = parent.children.flatMap((child): Array<(typeof parent.children)[number]> => {
      if (child.type === "link" || child.type === "linkReference") return [child];
      if (child.type !== "text") {
        if ("children" in child) visit(child);
        return [child];
      }
      const span = literalSpan(child, body);
      if (!span) return [child];
      const pieces: Array<Text | Strong> = [];
      let cursor = span.start;
      for (const mention of spans) {
        if (mention.start < cursor || mention.end > span.end) continue;
        if (mention.start > cursor) pieces.push({ type: "text", value: body.slice(cursor, mention.start) });
        pieces.push(mentionNode(mention));
        cursor = mention.end;
      }
      if (pieces.length === 0) return [child];
      if (cursor < span.end) pieces.push({ type: "text", value: body.slice(cursor, span.end) });
      return pieces;
    });
  };
  visit(tree);
}

// Renders each saved mention as bold `@CurrentName` (class `message-mention`). Takes the mentions as its option and
// reads the body from the file, so it drops into react-markdown's `remarkPlugins`.
export const remarkMessageMentions: Plugin<[readonly MessageMention[]], Root> = function remarkMessageMentions(mentions) {
  return (tree, file) => applyMessageMentions(tree, String(file.value), mentions);
};
