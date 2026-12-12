import { act } from "react";
import type { ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { Avatar, BackLink, Button, Chip, EmptyState, Field, Notice, PageHeader, Segmented, Toast, UnreadCount } from "../../../libs/ui/src/controls";
import { IconTile, PanelHeading } from "../../../libs/ui/src/icons";

function render(element: ReactElement) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(element));
  return {
    container,
    cleanup() {
      act(() => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    },
  };
}

it("renders a PageHeader with a focusable title, the eyebrow before it, and actions after the intro", () => {
  const view = render(<PageHeader eyebrow="Garden Club" title="Meetups" actions={<a href="/new">Propose</a>}>Plan together.</PageHeader>);
  try {
    const wrapper = view.container.firstElementChild;
    expect(wrapper?.className).toBe("page-header");
    const [intro, actions] = Array.from(wrapper?.children ?? []);
    expect(intro?.className).toBe("intro");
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

it("renders a plain intro section when a PageHeader has no actions", () => {
  const view = render(<PageHeader title="Members" />);
  try {
    expect(view.container.innerHTML).toBe('<section class="intro"><h1 tabindex="-1">Members</h1></section>');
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

it("renders a Notice as an info block by default and merges onto a child with asChild", () => {
  const view = render(<><Notice>Heads up</Notice><Notice asChild tone="danger"><article className="x">Cancelled</article></Notice></>);
  try {
    const plain = view.container.firstElementChild;
    expect(plain?.tagName).toBe("DIV");
    expect(plain?.className).toContain("notice");
    expect(plain?.getAttribute("data-tone")).toBe("info");
    const article = view.container.querySelector("article");
    expect(view.container.querySelectorAll("article")).toHaveLength(1);
    expect(article?.classList.contains("notice")).toBe(true);
    expect(article?.classList.contains("x")).toBe(true);
    expect(article?.getAttribute("data-tone")).toBe("danger");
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

it("renders an Avatar as a decorative first initial, with a large size", () => {
  const view = render(<><Avatar name=" Rae" /><Avatar name="Zoe" size="lg" /><Avatar name="  " /></>);
  try {
    const [small, large, blank] = Array.from(view.container.querySelectorAll("span.avatar"));
    expect(small?.textContent).toBe("R");
    expect(small?.getAttribute("aria-hidden")).toBe("true");
    expect(small?.classList.contains("avatar--lg")).toBe(false);
    expect(large?.classList.contains("avatar--lg")).toBe(true);
    expect(blank?.textContent).toBe("?");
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

it("renders decorative icons and tiles that never join the accessible name, and keeps the heading inside a panel heading", () => {
  const view = render(<PanelHeading icon="megaphone"><h2 id="news" tabIndex={-1}>Announcements</h2></PanelHeading>);
  try {
    const heading = view.container.querySelector(".panel-heading");
    const tile = heading?.querySelector(".icon-tile");
    expect(tile?.getAttribute("aria-hidden")).toBe("true");
    expect(tile?.getAttribute("data-size")).toBe("sm");
    expect(tile?.getAttribute("data-icon")).toBe("megaphone");
    expect(tile?.querySelector("svg")?.getAttribute("width")).toBe("18");
    expect(tile?.nextElementSibling?.id).toBe("news");
    expect(heading?.querySelector("h2")?.getAttribute("tabindex")).toBe("-1");
  } finally {
    view.cleanup();
  }
  const large = render(<IconTile name="info" />);
  try {
    expect(large.container.querySelector(".icon-tile")?.getAttribute("data-size")).toBe("md");
    expect(large.container.querySelector("svg")?.getAttribute("width")).toBe("20");
    expect(large.container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  } finally {
    large.cleanup();
  }
});
