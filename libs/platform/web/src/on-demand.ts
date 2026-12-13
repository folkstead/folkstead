import { notFound } from "@tanstack/react-router";
import { useEffect, useReducer } from "react";
import { areaOn } from "@folkstead/contracts/areas";
import type { ResolvedArea } from "@folkstead/contracts/areas";

/** A part of the app that downloads the first time it is needed. */
export interface OnDemand<M> {
  /** Starts or joins the download. A failed download is forgotten, so the next call tries again. */
  load(): Promise<M>;
  /** The part if it has arrived. */
  peek(): M | undefined;
  /** The part, for code that runs only after `load` succeeded (a route's component after its loader). Throws otherwise. */
  loaded(): M;
}

/**
 * Wraps a dynamic `import()`, so the code it names is a file of its own that the browser fetches only when `load` is
 * first called. Name the module so the built file is recognisable, such as `meetups-pages.tsx`.
 */
export function onDemand<M>(importer: () => Promise<M>): OnDemand<M> {
  let download: Promise<M> | undefined;
  let arrived: { part: M } | undefined;
  return {
    load() {
      download ??= importer().then((part) => {
        arrived = { part };
        return part;
      }, (error: unknown) => {
        download = undefined;
        throw error;
      });
      return download;
    },
    peek: () => arrived?.part,
    loaded() {
      if (arrived === undefined) throw new Error("This part of the app has not downloaded yet.");
      return arrived.part;
    },
  };
}

/** An area's pages for a route. When the area is off for this community the page is unavailable (notFound) and nothing is downloaded. */
export async function areaPages<M>(community: { features: readonly string[] }, area: string, part: OnDemand<M>, areas?: readonly ResolvedArea<string>[]): Promise<M> {
  if (!areaOn(community.features, area, areas)) notFound({ throw: true });
  return part.load();
}

/** The part once it has arrived, downloading it while `wanted`. A failed download is retried when `retryKey` changes. Never throws. */
export function useOnDemand<M>(part: OnDemand<M> | undefined, retryKey?: unknown): M | undefined {
  const [, arrived] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    if (part === undefined || part.peek() !== undefined) return;
    let current = true;
    part.load().then(() => {
      if (current) arrived();
    }, () => undefined);
    return () => {
      current = false;
    };
  }, [part, retryKey]);
  return part?.peek();
}
