import { useMemo } from "react";
import type { ComponentType } from "react";
import type { z } from "zod";
import type { Community } from "@folkstead/contracts/community";
import type { HomeCardProps, HomeLoad } from "./home-card";

/*
 * What an area draws in the community frame and on Home. Each area's web library builds these in a module of its own,
 * which the app downloads only while the area is on, and the app attaches them to the area by id.
 */

export interface UnreadWatcherProps {
  communityId: string;
  /** The open community, for a watcher whose area has features of its own that may be off. */
  community: Community;
  pathname: string;
  /** Reports the area's current count. The frame shows it on the area's tab, and the watcher resets it to zero when it unmounts. */
  onCount: (count: number) => void;
}

/** The unread watcher and the work for an open community, which the frame mounts while the area is on. */
export interface AreaFrame {
  Unread?: ComponentType<UnreadWatcherProps>;
  Work?: ComponentType<{ community: Community }>;
}

/** One entry of Home's response, as the page reads it before an area parses its own. */
export interface HomeEntry {
  readonly id: string;
  readonly data?: unknown;
}

/** What Home gives a card by id: the whole response, from which the card's area picks its own entry. */
export interface HomeCardRender extends Omit<HomeCardProps<never>, "load"> {
  area: string;
  id: string;
  load: HomeLoad<readonly HomeEntry[]>;
}

export interface AreaHome {
  /** The ids of the cards the area draws. */
  ids: readonly string[];
  /** Draws the card with this id. */
  Card: ComponentType<HomeCardRender>;
}

/**
 * Pairs an area's schema for its entry of Home's response with typed card components. Each card receives its own parsed
 * data. An entry that is missing, or does not parse, is that area's error state.
 */
export function dataCards<Data>(schema: z.ZodType<Data>, cards: Readonly<Record<string, ComponentType<HomeCardProps<Data>>>>): AreaHome {
  function Card({ area, id, load, ...props }: HomeCardRender) {
    const entry = load.status === "ready" ? load.data.find((item) => item.id === area)?.data : undefined;
    const parsed = useMemo(() => schema.safeParse(entry), [entry]);
    const Component = cards[id];
    if (Component === undefined) return null;
    const own: HomeLoad<Data> = load.status !== "ready" ? load : parsed.success ? { status: "ready", data: parsed.data } : { status: "error", retrying: false };
    return <Component {...props} load={own} />;
  }
  return { ids: Object.keys(cards), Card };
}

/** Cards that need nothing from Home's response. */
export function plainCards(cards: Readonly<Record<string, ComponentType<{ community: Community }>>>): AreaHome {
  function Card({ id, community }: HomeCardRender) {
    const Component = cards[id];
    return Component === undefined ? null : <Component community={community} />;
  }
  return { ids: Object.keys(cards), Card };
}
