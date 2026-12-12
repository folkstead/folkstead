import remarkParse from "remark-parse";
import { gfmAutolinkLiteralFromMarkdown } from "mdast-util-gfm-autolink-literal";
import { gfmStrikethroughFromMarkdown } from "mdast-util-gfm-strikethrough";
import { gfmAutolinkLiteral } from "micromark-extension-gfm-autolink-literal";
import { gfmStrikethrough } from "micromark-extension-gfm-strikethrough";
import type { Nodes, Parents, Root } from "mdast";
import { unified } from "unified";
import type { Plugin } from "unified";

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

function plainText(node: Nodes): string {
  switch (node.type) {
    case "text":
    case "inlineCode":
    case "code":
      return node.value;
    case "image":
    case "imageReference":
      return node.alt ?? "";
    case "break":
      return " ";
    case "root":
    case "blockquote":
    case "list":
    case "listItem":
      return node.children.map(plainText).join(" ");
    default:
      return "children" in node ? node.children.map(plainText).join("") : "";
  }
}

// Inline runs join with no gap; only block containers join with spaces.
export function messagePlainText(body: string): string {
  return plainText(parseMessageMarkdown(body)).replace(/\s+/gu, " ").trim();
}

// A summary of a message: flattened first, then cut, so a cut never leaves half
// a marker. A body with no readable text (an image with no alt) keeps its raw
// start so a summary is never empty.
export function messageExcerpt(body: string, length: number): string {
  return messagePlainText(body).slice(0, length) || body.slice(0, length);
}
