import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MessageText } from "./message-text";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function render(body: string) {
  act(() => root.render(<MessageText body={body} />));
  return container;
}

const anchors = () => Array.from(container.querySelectorAll("a"));

describe("MessageText elements", () => {
  it.each([
    ["**b**", "strong"],
    ["_i_", "em"],
    ["~~s~~", "del"],
    ["`c`", "code"],
    ["```\ncode\n```", "pre > code"],
    ["> q", "blockquote"],
    ["- a\n- b", "ul > li"],
    ["1. a\n2. b", "ol > li"],
    ["---", "hr"],
    ["one\n\ntwo", "p + p"],
  ])("renders %j as %s", (body, selector) => {
    expect(render(body).querySelector(".message-text " + selector)).not.toBeNull();
  });

  it("renders headings as bold paragraphs, not headings", () => {
    const view = render("# One\n\n###### Six");
    expect(view.querySelector("h1, h2, h3, h4, h5, h6")).toBeNull();
    expect(Array.from(view.querySelectorAll("p > strong"), (node) => node.textContent)).toEqual(["One", "Six"]);
  });

  it("renders a single newline as a line break and keeps plain text", () => {
    const view = render("hello\nworld");
    expect(view.querySelector("br")).not.toBeNull();
    expect(view.textContent).toBe("hello\nworld");
    expect(view.querySelector("p")?.innerHTML).toBe("hello<br>\nworld");
  });

  it("leaves a single tilde, tables, and task lists as text", () => {
    expect(render("~5 people and ~6").querySelector("del")).toBeNull();
    expect(render("~5 people and ~6").textContent).toBe("~5 people and ~6");
    expect(render("| a | b |\n| - | - |\n| 1 | 2 |").querySelector("table")).toBeNull();
    expect(render("- [ ] todo").querySelector("input")).toBeNull();
  });

  it("nests code inside a quote inside a list, and keeps links in code as code", () => {
    expect(render("- > `x`").querySelector("ul > li blockquote code")?.textContent).toBe("x");
    const view = render("`[a](https://example.com)`");
    expect(view.querySelector("a")).toBeNull();
    expect(view.querySelector("code")?.textContent).toBe("[a](https://example.com)");
  });
});

describe("MessageText safety", () => {
  it("shows raw HTML as typed", () => {
    const view = render("<script>alert(1)</script>\n\nhi <img src=x onerror=alert(1)> there <b>bold</b>");
    expect(view.querySelector("script, img, b")).toBeNull();
    expect(view.textContent).toContain("<script>alert(1)</script>");
    expect(view.textContent).toContain("<img src=x onerror=alert(1)>");
    expect(view.textContent).toContain("<b>bold</b>");
  });

  it("never renders an image and offers a link instead", () => {
    const view = render("![pic](https://evil.example/img.png)");
    expect(view.querySelector("img")).toBeNull();
    expect(anchors().map((node) => [node.textContent, node.getAttribute("href")])).toEqual([["pic", "https://evil.example/img.png"]]);
    expect(render("![](https://evil.example/img.png)").querySelector("a")?.textContent).toBe("https://evil.example/img.png");
    expect(render("![pic](javascript:alert(1))").querySelector("a")).toBeNull();
  });

  it.each([
    "[a](javascript:alert(1))",
    "[a](JAVASCRIPT:alert(1))",
    "[a]( javascript:alert(1))",
    "[a](data:text/html,<b>x</b>)",
    "[a](vbscript:x)",
    "[a](/relative)",
    "[a](//evil.example/x)",
    "[a](/c/synthetic-crew/meetups/../../admin)",
    "[a](/c/synthetic-crew/meetups/405a1877-a1bd-4c1d-8fe4-08e00a97219f?next=//evil.example)",
    "<javascript:alert(1)>",
    "[a][ref]\n\n[ref]: javascript:alert(1)",
    "**[a](javascript:alert(1))**",
  ])("renders no link for %j", (body) => {
    const view = render(body);
    expect(view.querySelector("a")).toBeNull();
    expect(view.querySelector("[href]")).toBeNull();
  });

  it("keeps the label of a rejected link as text", () => {
    expect(render("**[click](javascript:alert(1))**").querySelector("strong")?.textContent).toBe("click");
  });

  it("renders a scoped Meetup link from imported message history", () => {
    const path = "/c/synthetic-crew/meetups/405a1877-a1bd-4c1d-8fe4-08e00a97219f";
    expect(render(`[View Meetup](${path})\n\n` + "```\nUnfinished code example").querySelector("a")?.getAttribute("href")).toBe(path);
  });

  it("opens good links in a new tab without a referrer or opener", () => {
    render("[a](https://example.com/a) [m](mailto:x@example.com) [h](HTTP://example.com)");
    expect(anchors().map((node) => node.getAttribute("href"))).toEqual(["https://example.com/a", "mailto:x@example.com", "HTTP://example.com"]);
    for (const anchor of anchors()) {
      expect(anchor.getAttribute("target")).toBe("_blank");
      expect(anchor.getAttribute("rel")).toBe("noopener noreferrer nofollow");
    }
  });

  it("links bare addresses", () => {
    render("see https://example.com/a, www.example.com and a@example.com");
    expect(anchors().map((node) => node.getAttribute("href"))).toEqual(["https://example.com/a", "http://www.example.com", "mailto:a@example.com"]);
  });
});

describe("MessageText mentions", () => {
  const ana = { start: 3, end: 7, memberId: "405a1877-a1bd-4c1d-8fe4-08e00a97219f", displayName: "Ana Lopez" };

  function renderMentions(body: string, mentions: Parameters<typeof MessageText>[0]["mentions"]) {
    act(() => root.render(<MessageText body={body} mentions={mentions} />));
    return container;
  }

  it("renders a saved mention as the member's current name in bold", () => {
    const view = renderMentions("hi @Ana ok", [ana]);
    const mention = view.querySelector("strong.message-mention");
    expect(mention?.textContent).toBe("@Ana Lopez");
    expect(view.textContent).toBe("hi @Ana Lopez ok");
  });

  it("renders everyone as @everyone", () => {
    const view = renderMentions("@Everyone hello", [{ start: 0, end: 9, memberId: null, displayName: "everyone" }]);
    expect(view.querySelector(".message-mention")?.textContent).toBe("@everyone");
  });

  it("finds a mention after a line break and keeps the break", () => {
    const view = renderMentions("first\n@Ana now", [{ ...ana, start: 6, end: 10 }]);
    expect(view.querySelector("br")).not.toBeNull();
    expect(view.querySelector(".message-mention")?.textContent).toBe("@Ana Lopez");
  });

  it("leaves an unsaved at-sign as plain text", () => {
    const view = renderMentions("hi @Ana ok", []);
    expect(view.querySelector(".message-mention")).toBeNull();
    expect(view.textContent).toBe("hi @Ana ok");
    expect(render("hi @Ana ok").querySelector(".message-mention")).toBeNull();
  });
});
