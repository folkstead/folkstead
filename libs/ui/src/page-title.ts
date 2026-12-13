import { createContext, useSyncExternalStore } from "react";

/** The height of the shrunken sticky bar, in pixels: the page title counts as scrolled away once it is under it. */
export const compactBarHeight = 44;

/** A page's main action, offered to the sticky bar as an icon button that activates the page's own element. */
export interface BarAction {
  label: string;
  activate: () => void;
}

/** What a page header tells the app shell: its title, whether it has scrolled under the bar, and an opted-in action. */
export interface PageTitleHandoff {
  title: string;
  hidden: boolean;
  action?: BarAction;
}

export type PageTitleReporter = (handoff: PageTitleHandoff | undefined) => void;

/** Provided by the app shell. Without it a PageHeader reports nothing and behaves as a plain header. */
export const PageTitleContext = createContext<PageTitleReporter | undefined>(undefined);

/** True inside a sample of another page: its PageHeader leaves the browser title and the phone bar alone and shows a subheading. */
export const PageSampleContext = createContext(false);

/** The latest handoff, kept outside React so a scroll across the title re-renders only the bar that shows it. */
export function createPageTitleStore() {
  let current: PageTitleHandoff | undefined;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    report: (next: PageTitleHandoff | undefined) => {
      if (current?.title === next?.title && current?.hidden === next?.hidden
        && current?.action?.label === next?.action?.label) return;
      current = next;
      for (const listener of listeners) listener();
    },
  };
}

export type PageTitleStore = ReturnType<typeof createPageTitleStore>;

export function usePageTitleHandoff(store: PageTitleStore) {
  return useSyncExternalStore(store.subscribe, store.get);
}
