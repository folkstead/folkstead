import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { act } from "react";
import type { ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Avatar, BackLink, Button, Chip, EmptyState, Field, InlineError, Notice, PageHeader, SectionHeading, Segmented, Skeleton, SkeletonList, SkeletonRegion, SkeletonRows, Spinner, Toast, UnreadCount } from "@folkstead/ui/controls";
import { IconTile } from "@folkstead/ui/icons";
import { Sheet } from "@folkstead/ui/sheet";
import { Tray } from "@folkstead/ui/tray";

function render(element: ReactElement) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(element));
  return {
    container,
    rerender(next: ReactElement) { act(() => root.render(next)); },
    cleanup() {
      act(() => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    },
  };
}

it("renders a PageHeader with a focusable title, the eyebrow before it, and actions after the intro", () => {
  const view = render(<PageHeader eyebrow="Garden Club" title="Meetups" actions={[{ label: "Propose", icon: "plus", link: <a href="/new" /> }]}>Plan together.</PageHeader>);
  try {
    const header = view.container.querySelector(".masthead > .page-header");
    const [main, actions] = Array.from(header?.children ?? []);
    const intro = main?.querySelector("section.intro");
    expect(actions?.className).toBe("page-header-actions");
    expect(actions?.textContent).toBe("Propose");
    const title = intro?.querySelector("h1");
    expect(title?.getAttribute("tabindex")).toBe("-1");
    expect(intro?.firstElementChild?.className).toBe("eyebrow");
    expect(intro?.firstElementChild?.nextElementSibling).toBe(title);
    expect(intro?.querySelector("p.reading-text")?.textContent).toBe("Plan together.");
  } finally {
    view.cleanup();
  }
});

it("marks a plain PageHeader, puts its way back above the title, and leaves out actions it does not have", () => {
  const view = render(<PageHeader plain title="Notifications" back={{ label: "Your Communities", link: <a href="/communities" /> }} />);
  try {
    expect(view.container.querySelector(".masthead")?.hasAttribute("data-plain")).toBe(true);
    expect(view.container.querySelector(".masthead")?.firstElementChild?.matches('a.back-link[href="/communities"]')).toBe(true);
    expect(view.container.querySelector("a")?.textContent).toBe("Back to Your Communities");
    expect(view.container.querySelector(".page-header-actions")).toBeNull();
  } finally {
    view.cleanup();
  }
});

it("renders an EmptyState with the requested heading level, hint, and action", () => {
  const view = render(<EmptyState title="No meetups yet" headingLevel={3} action={<button type="button">Propose</button>}>Propose the first one.</EmptyState>);
  try {
    expect(view.container.querySelector("section.empty h3")?.textContent).toBe("No meetups yet");
    expect(view.container.querySelector("h2")).toBeNull();
    expect(view.container.querySelector("p.hint")?.textContent).toBe("Propose the first one.");
    expect(view.container.querySelector("button")?.textContent).toBe("Propose");
  } finally {
    view.cleanup();
  }
});

it("defaults an EmptyState heading to level two", () => {
  const view = render(<EmptyState title="Nothing here" />);
  try {
    expect(view.container.querySelector("section.empty h2")?.textContent).toBe("Nothing here");
  } finally {
    view.cleanup();
  }
});

it("renders Button asChild as a single anchor carrying the variant classes", () => {
  const view = render(<Button asChild variant="quiet"><a href="/next">Next</a></Button>);
  try {
    const anchors = view.container.querySelectorAll("a");
    expect(anchors).toHaveLength(1);
    expect(view.container.querySelectorAll("button")).toHaveLength(0);
    expect(anchors[0]?.classList.contains("button")).toBe(true);
    expect(anchors[0]?.classList.contains("button--quiet")).toBe(true);
  } finally {
    view.cleanup();
  }
});

it("supports the danger button variant", () => {
  const view = render(<Button variant="danger">Cancel meetup</Button>);
  try {
    expect(view.container.querySelector("button")?.classList.contains("button--danger")).toBe(true);
  } finally {
    view.cleanup();
  }
});

it("keeps a select Field associated with its label", () => {
  const view = render(<Field as="select" label="Visibility" hint="Who can see this." controlProps={{ name: "visibility" }} />);
  try {
    const select = view.container.querySelector("select");
    expect(select?.labels?.[0]?.textContent).toBe("Visibility");
    expect(select?.classList.contains("input")).toBe(true);
    expect(view.container.querySelector(".field")).not.toBeNull();
    expect(select?.getAttribute("aria-describedby")).toBe(view.container.querySelector(".hint")?.id);
  } finally {
    view.cleanup();
  }
});

it("puts a Field's error after its hint, marked by a decorative icon, and describes the control with both", () => {
  const view = render(<Field label="Title" hint="Keep it short." error="Enter a title." controlProps={{ name: "title" }} />);
  try {
    const [hint, error] = Array.from(view.container.querySelectorAll(".field > .input ~ *"));
    expect(hint?.textContent).toBe("Keep it short.");
    expect(error?.getAttribute("role")).toBe("alert");
    expect(error?.textContent).toBe("Enter a title.");
    expect(error?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    const input = view.container.querySelector("input");
    expect(input?.getAttribute("aria-invalid")).toBe("true");
    expect(input?.getAttribute("aria-describedby")).toBe(`${hint?.id} ${error?.id}`);
  } finally {
    view.cleanup();
  }
});

it("renders a Toast as a status live region", () => {
  const view = render(<Toast>Saved.</Toast>);
  try {
    const toast = view.container.querySelector("p.toast");
    expect(toast?.getAttribute("role")).toBe("status");
    expect(toast?.textContent).toBe("Saved.");
  } finally {
    view.cleanup();
  }
});

it("renders UnreadCount as a decorative count", () => {
  const view = render(<UnreadCount>99+</UnreadCount>);
  try {
    const count = view.container.querySelector("span.unread-count");
    expect(view.container.children).toHaveLength(1);
    expect(count?.getAttribute("aria-hidden")).toBe("true");
    expect(count?.textContent).toBe("99+");
  } finally {
    view.cleanup();
  }
});

it("renders a Chip that is neutral unless it has a tone", () => {
  const view = render(<><Chip>Proposed</Chip><Chip tone="danger">Cancelled</Chip></>);
  try {
    const [neutral, danger] = Array.from(view.container.querySelectorAll("span.chip"));
    expect(neutral?.textContent).toBe("Proposed");
    expect(neutral?.hasAttribute("data-tone")).toBe(false);
    expect(danger?.getAttribute("data-tone")).toBe("danger");
  } finally {
    view.cleanup();
  }
});

it("renders a Notice as an info row with its status first, and merges onto a child with asChild", () => {
  const view = render(<>
    <Notice label="Email sent">Check your inbox.</Notice>
    <Notice asChild tone="danger" label="Cancelled"><article className="x"><h3>Picnic</h3></article></Notice>
    <Notice tone="danger">Delete this note?</Notice>
  </>);
  try {
    const [plain, article, confirmation] = Array.from(view.container.children);
    expect(plain?.tagName).toBe("DIV");
    expect(plain?.classList.contains("notice")).toBe(true);
    expect(plain?.getAttribute("data-tone")).toBe("info");
    expect(plain?.firstElementChild?.className).toBe("notice-status");
    expect(plain?.firstElementChild?.textContent).toBe("Email sent");
    expect(view.container.querySelectorAll("article")).toHaveLength(1);
    expect(article?.tagName).toBe("ARTICLE");
    expect(article?.classList.contains("notice")).toBe(true);
    expect(article?.classList.contains("x")).toBe(true);
    expect(article?.getAttribute("data-tone")).toBe("danger");
    expect(Array.from(article?.children ?? [], (child) => child.textContent)).toEqual(["Cancelled", "Picnic"]);
    expect(confirmation?.querySelector(".notice-status")).toBeNull();
  } finally {
    view.cleanup();
  }
});

it("renders a Segmented switch as a labelled group of pressed-state buttons", () => {
  const onChange = vi.fn();
  const options = [{ value: "active", label: "Active" }, { value: "suspended", label: "Suspended" }] as const;
  const view = render(<Segmented label="Member access views" value="active" options={options} onChange={onChange} />);
  try {
    const group = view.container.querySelector("div.segmented");
    expect(group?.getAttribute("role")).toBe("group");
    expect(group?.getAttribute("aria-label")).toBe("Member access views");
    const buttons = Array.from(view.container.querySelectorAll("button"));
    expect(buttons.map((button) => button.textContent)).toEqual(["Active", "Suspended"]);
    expect(buttons.map((button) => button.type)).toEqual(["button", "button"]);
    expect(buttons.map((button) => button.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
    act(() => buttons[1]?.click());
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("suspended");
  } finally {
    view.cleanup();
  }
});

it("disables every Segmented button when the switch is disabled", () => {
  const options = [{ value: "a", label: "A" }, { value: "b", label: "B" }] as const;
  const view = render(<Segmented label="Views" value="a" options={options} onChange={() => undefined} disabled />);
  try {
    expect(Array.from(view.container.querySelectorAll("button")).every((button) => button.disabled)).toBe(true);
  } finally {
    view.cleanup();
  }
});

it("shows an Avatar photo as a decorative image and falls back to the initial when it fails", () => {
  const view = render(<Avatar name="Rae" photo="/photo.webp?v=1" />);
  try {
    const avatar = view.container.querySelector("span.avatar");
    const image = avatar?.querySelector("img");
    expect(image?.getAttribute("src")).toBe("/photo.webp?v=1");
    expect(image?.getAttribute("alt")).toBe("");
    expect(avatar?.getAttribute("aria-hidden")).toBe("true");
    expect(avatar?.textContent).toBe("");
    act(() => { image?.dispatchEvent(new Event("error")); });
    expect(avatar?.querySelector("img")).toBeNull();
    expect(avatar?.textContent).toBe("R");
    view.rerender(<Avatar name="Rae" photo="/photo.webp?v=2" />);
    expect(avatar?.querySelector("img")?.getAttribute("src")).toBe("/photo.webp?v=2");
  } finally {
    view.cleanup();
  }
});

it("renders an Avatar as a decorative initial, with a large size", () => {
  const view = render(<><Avatar name=" Rae" /><Avatar name="Zoe" size="lg" /></>);
  try {
    const [small, large] = Array.from(view.container.querySelectorAll("span.avatar"));
    expect(small?.getAttribute("aria-hidden")).toBe("true");
    expect(small?.classList.contains("avatar--lg")).toBe(false);
    expect(large?.classList.contains("avatar--lg")).toBe(true);
  } finally {
    view.cleanup();
  }
});

it.each([
  ["one word", " Rae ", "R"],
  ["two words", "Ana Author", "AA"],
  ["lowercase words", "photo owner", "PO"],
  ["the first and last of several words", "Maria del Carmen  Ruiz", "MR"],
  ["an emoji after a name", "Rae Lin \u{1F33B}", "RL"],
  ["a keycap emoji after a name", "Rae Lin 1\u{FE0F}\u{20E3}", "RL"],
  ["a letter whose capital is two letters", "\u00DFeta Alpha", "\u00DFA"],
  ["an emoji made of several code points", "\u{1F469}\u200D\u{1F33E}", "\u{1F469}\u200D\u{1F33E}"],
  ["punctuation before a word", "Ana (Annie)", "AA"],
  ["a combining accent", "E\u0301lodie Roux", "E\u0301R"],
  ["Cyrillic", "\u0410\u043D\u043D\u0430 \u041F\u0435\u0442\u0440\u043E\u0432\u0430", "\u0410\u041F"],
  ["Japanese without a space", "\u5C71\u7530\u592A\u90CE", "\u5C71"],
  ["a blank name", "  ", "?"],
])("shows the initials for %s", (_case, name, initials) => {
  const view = render(<Avatar name={name} />);
  try {
    expect(view.container.querySelector("span.avatar")?.textContent).toBe(initials);
  } finally {
    view.cleanup();
  }
});

it("sets the document title from the page title, the eyebrow, and the product name", () => {
  const view = render(<PageHeader eyebrow="Garden Club" title="Meetups" />);
  try {
    expect(document.title).toBe("Meetups \u00b7 Garden Club \u00b7 Folkstead");
  } finally {
    view.cleanup();
  }
  const sentence = render(<PageHeader title="This page is unavailable." />);
  try {
    expect(document.title).toBe("This page is unavailable \u00b7 Folkstead");
  } finally {
    sentence.cleanup();
  }
});

it("renders a BackLink as one link with a decorative chevron before its label", () => {
  const view = render(<BackLink><a href="/meetups">Back to Meetups</a></BackLink>);
  try {
    const link = view.container.querySelector("a.back-link");
    expect(link?.getAttribute("href")).toBe("/meetups");
    expect(link?.textContent).toBe("Back to Meetups");
    expect(link?.firstElementChild?.matches('svg[aria-hidden="true"]')).toBe(true);
    expect(view.container.querySelectorAll("a")).toHaveLength(1);
  } finally {
    view.cleanup();
  }
});

it("keeps the heading's own name and focus target in a SectionHeading, with the count and link beside it", () => {
  const view = render(<SectionHeading count={{ value: 3, label: "3 meetups" }} link={<a href="/meetups">All meetups</a>}>
    <h2 id="next" tabIndex={-1}>Upcoming Meetups</h2>
  </SectionHeading>);
  try {
    const row = view.container.querySelector(".section-heading");
    const heading = row?.querySelector("h2");
    expect(heading?.id).toBe("next");
    expect(heading?.getAttribute("tabindex")).toBe("-1");
    expect(heading?.textContent).toBe("Upcoming Meetups");
    const count = row?.querySelector(".section-heading-count");
    expect(count?.querySelector("[aria-hidden=true]")?.textContent).toBe("3");
    expect(count?.querySelector(".sr-only")?.textContent).toBe("3 meetups");
    expect(row?.lastElementChild?.matches('a[href="/meetups"]')).toBe(true);
    expect(row?.querySelector("svg, .icon-tile")).toBeNull();
    view.rerender(<SectionHeading><h3>Rules</h3></SectionHeading>);
    expect(view.container.innerHTML).toBe('<div class="section-heading"><h3>Rules</h3></div>');
  } finally {
    view.cleanup();
  }
});

it("renders a decorative icon tile", () => {
  const large = render(<IconTile name="info" />);
  try {
    expect(large.container.querySelector(".icon-tile")?.getAttribute("data-size")).toBe("md");
    expect(large.container.querySelector("svg")?.getAttribute("width")).toBe("20");
    expect(large.container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  } finally {
    large.cleanup();
  }
});

it("labels a Spinner for assistive technology and shows no visible loading text", () => {
  const view = render(<><Spinner label="Loading members" /><Spinner size="lg" label="Checking community access" /></>);
  try {
    const [small, large] = Array.from(view.container.querySelectorAll<HTMLElement>(".spinner"));
    expect(small?.getAttribute("role")).toBe("status");
    expect(small?.textContent).toBe("Loading members");
    expect(small?.querySelector(".sr-only")?.textContent).toBe("Loading members");
    expect(small?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(small?.getAttribute("data-size")).toBeNull();
    expect(large?.getAttribute("data-size")).toBe("lg");
    expect(large?.querySelector(".sr-only")?.textContent).toBe("Checking community access");
    expect(Array.from(view.container.querySelectorAll(".spinner")).every((spinner) => spinner.textContent?.match(/…|\.\.\./) === null)).toBe(true);
  } finally {
    view.cleanup();
  }
});

it("keeps a pending Button's label, disables it, marks it busy, and covers the label with a hidden spinner", () => {
  const onClick = vi.fn();
  const view = render(<Button pending onClick={onClick}>Save changes</Button>);
  try {
    const button = view.container.querySelector("button");
    expect(button?.disabled).toBe(true);
    expect(button?.getAttribute("aria-busy")).toBe("true");
    expect(button?.hasAttribute("data-pending")).toBe(true);
    expect(button?.textContent).toBe("Save changes");
    expect(button?.querySelector(".button-label")?.textContent).toBe("Save changes");
    expect(button?.querySelector(".button-spinner")?.getAttribute("aria-hidden")).toBe("true");
    expect(button?.querySelector(".button-spinner [role=status]")).toBeNull();
    button?.click();
    expect(onClick).not.toHaveBeenCalled();
  } finally {
    view.cleanup();
  }
});

it("leaves a Button that is not pending ordinary, and honors its own disabled state while pending", () => {
  const idle = render(<Button pending={false}>Save changes</Button>);
  try {
    const button = idle.container.querySelector("button");
    expect(button?.disabled).toBe(false);
    expect(button?.hasAttribute("aria-busy")).toBe(false);
    expect(button?.querySelector(".button-spinner")).toBeNull();
    expect(button?.textContent).toBe("Save changes");
  } finally {
    idle.cleanup();
  }
  const blocked = render(<Button pending={false} disabled>Save changes</Button>);
  try {
    expect(blocked.container.querySelector("button")?.disabled).toBe(true);
  } finally {
    blocked.cleanup();
  }
  const plain = render(<Button>Save changes</Button>);
  try {
    expect(plain.container.querySelector(".button-label")).toBeNull();
  } finally {
    plain.cleanup();
  }
});

it("keeps a pending Button natively enabled when the caller passes aria-disabled, so focus stays", () => {
  const onClick = vi.fn();
  const view = render(<Button variant="quiet" pending aria-disabled onClick={onClick}>Refresh</Button>);
  try {
    const button = view.container.querySelector("button");
    expect(button?.disabled).toBe(false);
    expect(button?.getAttribute("aria-disabled")).toBe("true");
    expect(button?.getAttribute("aria-busy")).toBe("true");
    expect(button?.hasAttribute("data-pending")).toBe(true);
    expect(button?.textContent).toBe("Refresh");
    expect(button?.querySelector(".button-spinner")?.getAttribute("aria-hidden")).toBe("true");
    act(() => button?.focus());
    expect(document.activeElement).toBe(button);
  } finally {
    view.cleanup();
  }
  const settled = render(<Button pending={false} aria-disabled={false}>Refresh</Button>);
  try {
    const button = settled.container.querySelector("button");
    expect(button?.disabled).toBe(false);
    expect(button?.hasAttribute("aria-busy")).toBe(false);
    expect(button?.querySelector(".button-spinner")).toBeNull();
  } finally {
    settled.cleanup();
  }
});

it("renders Skeleton blocks as decorative, sized by the caller, inside one labelled region", () => {
  const view = render(<SkeletonRegion label="Loading conversations" className="stack-tight">
    <Skeleton width={28} height="1.5rem" shape="round" className="extra" />
    <Skeleton shape="line" width="60%" />
  </SkeletonRegion>);
  try {
    const region = view.container.firstElementChild;
    expect(region?.getAttribute("role")).toBe("status");
    expect(region?.className).toBe("stack-tight");
    expect(region?.textContent).toBe("Loading conversations");
    const [round, line] = Array.from(region?.querySelectorAll<HTMLElement>(".skeleton") ?? []);
    expect(round?.getAttribute("aria-hidden")).toBe("true");
    expect(round?.style.width).toBe("28px");
    expect(round?.style.height).toBe("1.5rem");
    expect(round?.getAttribute("data-shape")).toBe("round");
    expect(round?.classList.contains("extra")).toBe(true);
    expect(line?.getAttribute("data-shape")).toBe("line");
    expect(line?.style.width).toBe("60%");
  } finally {
    view.cleanup();
  }
});

it("renders SkeletonRows from the real row markup, with the requested count and lines, behind one label", () => {
  const view = render(<SkeletonRows label="Loading conversations" count={4} lines={2} className="dashboard-rows" />);
  try {
    expect(view.container.firstElementChild?.getAttribute("role")).toBe("status");
    expect(view.container.textContent).toBe("Loading conversations");
    const list = view.container.querySelector("ul");
    expect(list?.getAttribute("aria-hidden")).toBe("true");
    expect(list?.className).toBe("item-rows dashboard-rows");
    expect(list?.querySelectorAll("li")).toHaveLength(4);
    // The same link, title, and meta elements as a real row, each holding one inline bar.
    const row = list?.querySelector("li > a");
    expect(row?.getAttribute("aria-hidden")).toBe("true");
    expect(Array.from(row?.children ?? [], (child) => child.className)).toEqual(["item-title", "meta"]);
    expect(row?.querySelectorAll(".item-title > .skeleton[data-shape=inline], .meta > .skeleton[data-shape=inline]")).toHaveLength(2);
  } finally {
    view.cleanup();
  }
  const single = render(<SkeletonRows label="Loading unread chat" count={2} lines={1} />);
  try {
    expect(single.container.querySelectorAll("li:first-child a > *")).toHaveLength(1);
    expect(single.container.querySelector("li:first-child a > .item-title")).not.toBeNull();
  } finally {
    single.cleanup();
  }
});

it("renders SkeletonList with at least one row, using the caller's row markup", () => {
  const view = render(<SkeletonList label="Loading things" count={0} className="chat-dm-items">{(index) => <a className="chat-dm-link" data-row={index} />}</SkeletonList>);
  try {
    expect(view.container.querySelectorAll("ul.chat-dm-items > li > a.chat-dm-link")).toHaveLength(1);
    expect(view.container.textContent).toBe("Loading things");
  } finally {
    view.cleanup();
  }
  const many = render(<SkeletonList label="Loading things" count={5}>{() => <span />}</SkeletonList>);
  try {
    expect(many.container.querySelectorAll("li")).toHaveLength(5);
  } finally {
    many.cleanup();
  }
});

it("delays every indicator by the loading delay and animates only when motion is allowed", () => {
  const read = (name: string) => readFileSync(fileURLToPath(new URL("../../../libs/ui/src/" + name, import.meta.url)), "utf8");
  expect(read("tokens.css")).toContain("--loading-delay: 200ms;");
  const css = read("controls.css");
  expect(css).toMatch(/\.spinner, \.skeleton, \.button-spinner \{ animation: loading-reveal 0s linear var\(--loading-delay\) both; \}/);
  expect(css).toMatch(/\.button\[data-pending\] > \.button-label \{ animation: loading-hide 0s linear var\(--loading-delay\) both; \}/);
  const motion = css.slice(css.indexOf("@media (prefers-reduced-motion: no-preference)"));
  const outside = css.slice(0, css.indexOf("@media (prefers-reduced-motion: no-preference)"));
  expect(motion).toContain("animation: spinner-rotate");
  expect(motion).toContain("skeleton-shimmer 1.4s");
  expect(outside).not.toContain("spinner-rotate 800ms");
  expect(outside).not.toContain("skeleton-shimmer 1.4s");
});

it("announces an InlineError as an alert, merges classes and props, and renders nothing without a message", () => {
  const view = render(<InlineError className="meetup-page-error" id="note" tabIndex={-1}>Try again.</InlineError>);
  try {
    const error = view.container.firstElementChild;
    expect(error?.tagName).toBe("P");
    expect(error?.getAttribute("role")).toBe("alert");
    expect(error?.className).toBe("error meetup-page-error");
    expect(error?.id).toBe("note");
    expect(error?.getAttribute("tabindex")).toBe("-1");
  } finally {
    view.cleanup();
  }
  const plain = render(<InlineError>Oops</InlineError>);
  try {
    expect(plain.container.firstElementChild?.className).toBe("error");
  } finally {
    plain.cleanup();
  }
  for (const empty of [undefined, null, false, ""]) {
    const blank = render(<InlineError>{empty}</InlineError>);
    try {
      expect(blank.container.innerHTML).toBe("");
    } finally {
      blank.cleanup();
    }
  }
});

describe("Sheet", () => {
  function page({ open, opener = true, onClose = () => undefined }: { open: boolean; opener?: boolean; onClose?: () => void }) {
    return <main>
      <h1 tabIndex={-1}>Meetups</h1>
      {opener && <button type="button" id="opener">Choose</button>}
      {open && <Sheet title="Choose a Place" onClose={onClose}><a href="/away">Away</a></Sheet>}
    </main>;
  }
  const settle = () => act(() => Promise.resolve());
  const openerOf = (container: HTMLElement) => container.querySelector<HTMLElement>("#opener");
  const press = (target: Element, at: { clientX: number; clientY: number }) => act(() => {
    target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, ...at }));
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, ...at }));
  });

  it("is a dialog named by its title, with a Close button that has the first focus", () => {
    const onClose = vi.fn();
    const view = render(page({ open: true, onClose }));
    try {
      const dialog = view.container.querySelector("dialog");
      expect(dialog?.open).toBe(true);
      const heading = dialog?.querySelector("h2");
      expect(heading?.textContent).toBe("Choose a Place");
      expect(dialog?.getAttribute("aria-labelledby")).toBe(heading?.id);
      const close = dialog?.querySelector<HTMLButtonElement>('button[aria-label="Close"]');
      expect(document.activeElement).toBe(close);
      act(() => close?.click());
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      view.cleanup();
    }
  });

  it("closes on Escape and on a press of the backdrop, but not on a press inside or one that only ends outside", () => {
    const onClose = vi.fn();
    const view = render(page({ open: true, onClose }));
    try {
      const dialog = view.container.querySelector("dialog");
      if (!dialog) throw new Error("Missing the sheet");
      dialog.getBoundingClientRect = () => new DOMRect(0, 400, 320, 240);
      press(dialog, { clientX: 100, clientY: 500 });
      act(() => { dialog.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 100, clientY: 20 })); });
      expect(onClose).not.toHaveBeenCalled();
      press(dialog, { clientX: 100, clientY: 20 });
      expect(onClose).toHaveBeenCalledTimes(1);
      act(() => { dialog.dispatchEvent(new Event("cancel", { cancelable: true })); });
      expect(onClose).toHaveBeenCalledTimes(2);
    } finally {
      view.cleanup();
    }
  });

  it("returns focus to the control that opened it", async () => {
    const view = render(page({ open: false }));
    try {
      openerOf(view.container)?.focus();
      view.rerender(page({ open: true }));
      view.rerender(page({ open: false }));
      await settle();
      expect(document.activeElement).toBe(openerOf(view.container));
    } finally {
      view.cleanup();
    }
  });

  it("returns focus to the page title when the opener went away with the sheet", async () => {
    const view = render(page({ open: false }));
    try {
      openerOf(view.container)?.focus();
      view.rerender(page({ open: true }));
      view.rerender(page({ open: false, opener: false }));
      await settle();
      expect(document.activeElement).toBe(view.container.querySelector("h1"));
    } finally {
      view.cleanup();
    }
  });
});

describe("Tray", () => {
  class FakeViewport extends EventTarget {
    height = 640;
    scale = 1;
    resize(height: number) {
      this.height = height;
      act(() => { this.dispatchEvent(new Event("resize")); });
    }
  }
  let viewport: FakeViewport;
  beforeEach(() => {
    viewport = new FakeViewport();
    vi.stubGlobal("visualViewport", viewport);
    vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(640);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const form = <form><input aria-label="Place" /><Tray label="Your reply"><button type="button">Yes</button></Tray></form>;
  const inPage = (container: HTMLElement) => container.querySelector(".tray")?.hasAttribute("data-in-page");

  it("is a labelled region where it stands in the page", () => {
    const view = render(form);
    try {
      const tray = view.container.querySelector("input + section");
      expect(tray?.getAttribute("aria-label")).toBe("Your reply");
      expect(inPage(view.container)).toBe(false);
    } finally {
      view.cleanup();
    }
  });

  it("returns to the page while the on-screen keyboard is open, until it has closed", () => {
    const view = render(form);
    try {
      view.container.querySelector("input")?.focus();
      viewport.resize(360);
      expect(inPage(view.container)).toBe(true);
      // Tapping a button blurs the field first. The button must not move away from the finger.
      view.container.querySelector("button")?.focus();
      expect(inPage(view.container)).toBe(true);
      viewport.resize(640);
      expect(inPage(view.container)).toBe(false);
    } finally {
      view.cleanup();
    }
  });

  it("knows the keyboard is open when it appears while the member is typing", () => {
    const view = render(<form><input aria-label="Place" /></form>);
    try {
      view.container.querySelector("input")?.focus();
      viewport.resize(360);
      view.rerender(form);
      expect(inPage(view.container)).toBe(true);
    } finally {
      view.cleanup();
    }
  });

  it("is in the page from its first render when the keyboard is already open, and moves nothing", () => {
    // The part of the style sheet that makes a tray float.
    const style = document.createElement("style");
    style.textContent = ".tray:not([data-in-page]) { position: fixed; }";
    document.head.append(style);
    const shared = vi.spyOn(document.documentElement.style, "setProperty");
    const scrolled = vi.fn();
    const view = render(<form><input aria-label="Place" /></form>);
    try {
      const input = view.container.querySelector("input");
      if (!input) throw new Error("Missing field");
      input.scrollIntoView = scrolled;
      // Behind a tray at the bottom of the screen.
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 300, 300, 50));
      input.focus();
      viewport.resize(360);
      view.rerender(form);
      expect(inPage(view.container)).toBe(true);
      expect(shared.mock.calls.filter(([property]) => property === "--tray-height")).toEqual([]);
      expect(scrolled).not.toHaveBeenCalled();
      viewport.resize(640);
      expect(shared.mock.calls.filter(([property]) => property === "--tray-height")).toEqual([["--tray-height", "50px"]]);
    } finally {
      view.cleanup();
      style.remove();
    }
  });

  it("stays put for a pinch zoom, a browser bar, and a shorter window with no field in use", () => {
    const view = render(form);
    try {
      viewport.resize(360);
      expect(inPage(view.container)).toBe(false);
      view.container.querySelector("input")?.focus();
      viewport.resize(570);
      expect(inPage(view.container)).toBe(false);
      viewport.scale = 2;
      viewport.resize(320);
      expect(inPage(view.container)).toBe(false);
    } finally {
      view.cleanup();
    }
  });
});
