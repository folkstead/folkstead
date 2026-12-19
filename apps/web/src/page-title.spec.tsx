import { act } from "react";
import type { ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PageHeader } from "@folkstead/ui/controls";
import { PageReturnContext, PageTitleContext, createPageTitleStore } from "@folkstead/ui/page-title";
import type { PageAction, PageTitleHandoff } from "@folkstead/ui/page-title";

interface ObservedEntry {
  isIntersecting: boolean;
  boundingClientRect: { bottom: number };
}

/** A stand-in for the browser's observer that lets a test decide when the page title crosses the sticky bar. */
class FakeObserver {
  static instances: FakeObserver[] = [];
  observed: Element[] = [];
  disconnected = false;
  constructor(readonly callback: (entries: ObservedEntry[]) => void, readonly options: { rootMargin?: string }) {
    FakeObserver.instances.push(this);
  }
  observe(element: Element) {
    this.observed.push(element);
  }
  disconnect() {
    this.disconnected = true;
  }
  report(entry: ObservedEntry) {
    act(() => this.callback([entry]));
  }
}

const scrolledUnder: ObservedEntry = { isIntersecting: false, boundingClientRect: { bottom: 20 } };
const inView: ObservedEntry = { isIntersecting: true, boundingClientRect: { bottom: 120 } };
const belowTheFold: ObservedEntry = { isIntersecting: false, boundingClientRect: { bottom: 1_400 } };

beforeEach(() => {
  FakeObserver.instances = [];
  // jsdom lays nothing out, so every title would measure as scrolled past the top.
  vi.spyOn(HTMLHeadingElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 100, 300, 32));
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("IntersectionObserver", FakeObserver);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function render(element: ReactElement) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  let mounted = true;
  const unmount = () => {
    if (!mounted) return;
    mounted = false;
    act(() => root.unmount());
  };
  act(() => root.render(element));
  return {
    container,
    rerender: (next: ReactElement) => act(() => root.render(next)),
    unmount,
    cleanup() {
      unmount();
      container.remove();
    },
  };
}

function observer() {
  const [instance] = FakeObserver.instances;
  if (!instance) throw new Error("Expected the page title to be observed");
  return instance;
}

it("reports the page title and whether it has scrolled under the bar, and clears when the page goes away", () => {
  const report = vi.fn<(handoff: PageTitleHandoff | undefined) => void>();
  const view = render(<PageTitleContext.Provider value={report}><PageHeader eyebrow="Garden Club" title="Meetups" /></PageTitleContext.Provider>);
  try {
    expect(report).toHaveBeenLastCalledWith({ title: "Meetups", hidden: false, plain: false });
    const watching = observer();
    // The observer's top edge sits below the 44px compact bar.
    expect(watching.options.rootMargin).toBe("-44px 0px 0px 0px");
    expect(watching.observed).toEqual([view.container.querySelector("h1")]);

    watching.report(scrolledUnder);
    expect(report).toHaveBeenLastCalledWith({ title: "Meetups", hidden: true, plain: false });
    watching.report(inView);
    expect(report).toHaveBeenLastCalledWith({ title: "Meetups", hidden: false, plain: false });
    // A title still below the viewport has not been scrolled past.
    watching.report(belowTheFold);
    expect(report).toHaveBeenLastCalledWith({ title: "Meetups", hidden: false, plain: false });

    view.unmount();
    expect(watching.disconnected).toBe(true);
    expect(report).toHaveBeenLastCalledWith(undefined);
  } finally {
    view.cleanup();
  }
});

it("reports a changed title", () => {
  const report = vi.fn<(handoff: PageTitleHandoff | undefined) => void>();
  const view = render(<PageTitleContext.Provider value={report}><PageHeader title="Meetups" /></PageTitleContext.Provider>);
  try {
    view.rerender(<PageTitleContext.Provider value={report}><PageHeader title="Discussions" /></PageTitleContext.Provider>);
    expect(report).toHaveBeenLastCalledWith({ title: "Discussions", hidden: false, plain: false });
  } finally {
    view.cleanup();
  }
});

const propose: PageAction = { label: "Propose a meetup", icon: "plus", link: <a href="/new" /> };
const meetups = { label: "Meetups", link: <a href="/meetups" /> };

function phone() {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(max-width: 620px)" }));
}

it("draws its own actions and way back without a bar to hold them, at any width", () => {
  phone();
  const view = render(<PageHeader title="Garden Walk" back={meetups} actions={[propose]} />);
  try {
    expect(view.container.querySelector("a.back-link")?.textContent).toBe("Back to Meetups");
    expect(view.container.querySelector(".page-header-actions a")?.textContent).toBe("Propose a meetup");
  } finally {
    view.cleanup();
  }
});

it("hands the way back and the actions to a phone's bar instead of drawing them", () => {
  phone();
  const report = vi.fn<(handoff: PageTitleHandoff | undefined) => void>();
  const actions = [propose];
  const view = render(<PageTitleContext.Provider value={report}><PageHeader title="Garden Walk" ancestors={[meetups]} actions={actions} /></PageTitleContext.Provider>);
  try {
    expect(report.mock.lastCall?.[0]?.ancestors).toEqual([meetups]);
    expect(report.mock.lastCall?.[0]?.actions).toBe(actions);
    expect(view.container.querySelector("a")).toBeNull();
    observer().report(scrolledUnder);
    expect(report.mock.lastCall?.[0]).toMatchObject({ hidden: true, actions });
  } finally {
    view.cleanup();
  }
});

it("keeps a phone page's actions in the header when the page has no parent", () => {
  phone();
  const view = render(<PageTitleContext.Provider value={() => undefined}><PageHeader title="Meetups" actions={[propose]} /></PageTitleContext.Provider>);
  try {
    expect(view.container.querySelector(".page-header-actions a")?.textContent).toBe("Propose a meetup");
  } finally {
    view.cleanup();
  }
});

it("goes back to the checklist that opened the page instead of the page's own parent", () => {
  const view = render(<PageReturnContext.Provider value={{ label: "Account Setup", link: <a href="/account/setup" /> }}>
    <PageHeader title="Notifications" back={{ label: "Your Communities", link: <a href="/communities" /> }} />
  </PageReturnContext.Provider>);
  try {
    expect(Array.from(view.container.querySelectorAll("a"), (link) => link.textContent)).toEqual(["Back to Account Setup"]);
  } finally {
    view.cleanup();
  }
});

it("reports the page without watching its title in a browser without IntersectionObserver", () => {
  vi.stubGlobal("IntersectionObserver", undefined);
  const report = vi.fn<(handoff: PageTitleHandoff | undefined) => void>();
  const view = render(<PageTitleContext.Provider value={report}><PageHeader plain title="Members" /></PageTitleContext.Provider>);
  try {
    expect(report.mock.lastCall?.[0]).toMatchObject({ title: "Members", plain: true });
  } finally {
    view.cleanup();
  }
});

it("keeps the latest handoff in a store that tells subscribers only about changes", () => {
  const store = createPageTitleStore();
  const listener = vi.fn();
  const unsubscribe = store.subscribe(listener);
  expect(store.get()).toBeUndefined();
  store.report({ title: "Meetups", hidden: false, plain: false });
  store.report({ title: "Meetups", hidden: false, plain: false });
  expect(listener).toHaveBeenCalledTimes(1);
  store.report({ title: "Meetups", hidden: true, plain: false });
  expect(store.get()).toEqual({ title: "Meetups", hidden: true, plain: false });
  expect(listener).toHaveBeenCalledTimes(2);
  store.report(undefined);
  expect(store.get()).toBeUndefined();
  unsubscribe();
  store.report({ title: "Members", hidden: false, plain: false });
  expect(listener).toHaveBeenCalledTimes(3);
});
