import { cloneElement, createContext, useSyncExternalStore } from "react";
import type { ComponentPropsWithoutRef, MutableRefObject, ReactElement, ReactNode } from "react";
import type { IconName } from "./icons";

/** The height of the wider screens' shrunken sticky bar, in pixels, used until the shell has measured its own bar. */
export const compactBarHeight = 44;

/** A link without its words: the header and the bar add those, so `<Link to="/communities" />` is enough. */
export type BareLink = ReactElement<ComponentPropsWithoutRef<"a"> & { activeOptions?: { exact: boolean } }>;

/** A parent link supplied by the feature that owns the page, including its route and search state. */
export interface PageAncestor {
  label: string;
  /** What the phone bar shows instead of a label a member wrote, such as "Meetup" for a Meetup's title. */
  phoneLabel?: string;
  link: BareLink;
}

/** A way back that stays at the same address, such as from an editor to its list. */
export interface PageBackButton {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
}

export type PageBack = PageAncestor | PageBackButton;

/**
 * One of a page's actions, declared once. Wider screens, and a phone page with no way back in its bar, show it as a button in
 * the header. Elsewhere on phones one action is an icon button in the bar and several go in its More actions menu.
 */
export type PageAction = {
  label: string;
  icon: IconName;
  /** How the button looks in the header. `secondary` unless given. */
  variant?: "primary" | "secondary" | "quiet" | "danger";
  /** Put this action in the phone's More actions menu even when it is the only action. */
  inMenu?: boolean;
} & (
  | { link: BareLink; onSelect?: never }
  | {
    link?: never;
    onSelect: () => void;
    pending?: boolean;
    disabled?: boolean;
    /** Set when the action opens and closes something on the page. */
    expanded?: boolean;
    /** The control that shows the action now: its button, or the menu that holds it. Use it to return focus. */
    controlRef?: MutableRefObject<HTMLButtonElement | null>;
  }
);

/** Draws a bare link with its words. A parent's route link is current only on the parent itself, never on the pages under it. */
export function drawLink(link: BareLink, props: ComponentPropsWithoutRef<"a">, children: ReactNode) {
  return cloneElement(link, link.type === "a" ? props : { ...props, activeOptions: { exact: true } }, children);
}

export const PageAncestorsContext = createContext<readonly PageAncestor[] | undefined>(undefined);
export const StickyHeightContext = createContext(compactBarHeight);

/** Where a page opened from a checklist goes back to, instead of its own parent. Provided by the app shell. */
export const PageReturnContext = createContext<PageBack | undefined>(undefined);

/** What a page header tells the app shell, so the top bar can match the page. */
export interface PageTitleHandoff {
  title: string;
  /** Whether the title has scrolled under the bar. */
  hidden: boolean;
  /** The page is a job, with no tint for the bar to share. */
  plain?: boolean;
  /** Takes the place of the nearest ancestor on phones. Wider screens show it above the header. */
  back?: PageBack;
  ancestors?: readonly PageAncestor[];
  /** The actions the phone bar shows in the header's place. */
  actions?: readonly PageAction[];
  /** The actions the place bar shows, for a page whose masthead is not on screen. */
  placeActions?: readonly PageAction[];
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
      if (current?.title === next?.title && current?.hidden === next?.hidden && current?.plain === next?.plain
        && current?.back === next?.back && current?.actions === next?.actions && current?.placeActions === next?.placeActions && current?.ancestors === next?.ancestors) return;
      current = next;
      for (const listener of listeners) listener();
    },
  };
}

export type PageTitleStore = ReturnType<typeof createPageTitleStore>;

export function usePageTitleHandoff(store: PageTitleStore) {
  return useSyncExternalStore(store.subscribe, store.get);
}
