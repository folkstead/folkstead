import { act } from "react";
import type { ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PageHeader } from "../../../libs/ui/src/controls";
import { PageTitleContext, createPageTitleStore } from "../../../libs/ui/src/page-title";
import type { PageTitleHandoff } from "../../../libs/ui/src/page-title";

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
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("IntersectionObserver", FakeObserver);
});

afterEach(() => {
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
    expect(report).toHaveBeenLastCalledWith({ title: "Meetups", hidden: false });
    const watching = observer();
    // The observer's top edge sits below the 44px compact bar.
    expect(watching.options.rootMargin).toBe("-44px 0px 0px 0px");
    expect(watching.observed).toEqual([view.container.querySelector("h1")]);

    watching.report(scrolledUnder);
    expect(report).toHaveBeenLastCalledWith({ title: "Meetups", hidden: true });
    watching.report(inView);
    expect(report).toHaveBeenLastCalledWith({ title: "Meetups", hidden: false });
    // A title still below the viewport has not been scrolled past.
    watching.report(belowTheFold);
    expect(report).toHaveBeenLastCalledWith({ title: "Meetups", hidden: false });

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
    expect(report).toHaveBeenLastCalledWith({ title: "Discussions", hidden: false });
  } finally {
    view.cleanup();
  }
});

it("behaves as before without a provider: it observes nothing and renders the same markup", () => {
  const view = render(<PageHeader title="Members" actions={<a href="/x">Go</a>} barAction="plus" />);
  try {
    expect(FakeObserver.instances).toHaveLength(0);
    expect(view.container.innerHTML).toBe('<div class="page-header"><section class="intro"><h1 tabindex="-1">Members</h1></section><div class="page-header-actions"><a href="/x">Go</a></div></div>');
  } finally {
    view.cleanup();
  }
});

it("skips the handoff in a browser without IntersectionObserver", () => {
  vi.stubGlobal("IntersectionObserver", undefined);
  const report = vi.fn<(handoff: PageTitleHandoff | undefined) => void>();
  const view = render(<PageTitleContext.Provider value={report}><PageHeader title="Members" /></PageTitleContext.Provider>);
  try {
    expect(report).not.toHaveBeenCalled();
    expect(view.container.querySelector("h1")?.textContent).toBe("Members");
  } finally {
    view.cleanup();
  }
});

it("hands its first action to the bar only when the page opts in, and activates the original element", () => {
  const onClick = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
  const report = vi.fn<(handoff: PageTitleHandoff | undefined) => void>();
  const header = (barAction: "plus" | undefined) => (
    <PageTitleContext.Provider value={report}>
      <PageHeader title="Meetups" actions={<><a href="/new" onClick={onClick}> Propose a meetup </a><button type="button">Other</button></>} barAction={barAction} />
    </PageTitleContext.Provider>
  );
  const view = render(header("plus"));
  try {
    observer().report(scrolledUnder);
    const handoff = report.mock.lastCall?.[0];
    expect(handoff?.hidden).toBe(true);
    expect(handoff?.action?.label).toBe("Propose a meetup");
    expect(onClick).not.toHaveBeenCalled();
    handoff?.action?.activate();
    expect(onClick).toHaveBeenCalledTimes(1);
    // The action is not rendered a second time by the header itself.
    expect(view.container.querySelectorAll("a")).toHaveLength(1);
  } finally {
    view.cleanup();
  }

  report.mockClear();
  FakeObserver.instances = [];
  const optedOut = render(header(undefined));
  try {
    observer().report(scrolledUnder);
    expect(report).toHaveBeenLastCalledWith({ title: "Meetups", hidden: true });
  } finally {
    optedOut.cleanup();
  }
});

it("offers no bar action when an opted-in header has no actions", () => {
  const report = vi.fn<(handoff: PageTitleHandoff | undefined) => void>();
  const view = render(<PageTitleContext.Provider value={report}><PageHeader title="Discussions" barAction="plus" /></PageTitleContext.Provider>);
  try {
    observer().report(scrolledUnder);
    expect(report).toHaveBeenLastCalledWith({ title: "Discussions", hidden: true });
  } finally {
    view.cleanup();
  }
});

it("keeps the latest handoff in a store that tells subscribers only about changes", () => {
  const store = createPageTitleStore();
  const listener = vi.fn();
  const unsubscribe = store.subscribe(listener);
  expect(store.get()).toBeUndefined();
  store.report({ title: "Meetups", hidden: false });
  store.report({ title: "Meetups", hidden: false });
  expect(listener).toHaveBeenCalledTimes(1);
  store.report({ title: "Meetups", hidden: true });
  expect(store.get()).toEqual({ title: "Meetups", hidden: true });
  expect(listener).toHaveBeenCalledTimes(2);
  store.report(undefined);
  expect(store.get()).toBeUndefined();
  unsubscribe();
  store.report({ title: "Members", hidden: false });
  expect(listener).toHaveBeenCalledTimes(3);
});
