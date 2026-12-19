import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef } from "react";
import type { RefObject } from "react";
import type { CommunityLiveTopic } from "@folkstead/contracts/community-live";
import { Button, Notice } from "@folkstead/ui/controls";
import { useCommunityLiveTopic } from "./community-live";
import type { useRefreshedResource } from "./state";

type Unsaved = "draft" | "saving";
type Report = (place: string, state: Unsaved | undefined) => void;
type Resource<T> = ReturnType<typeof useRefreshedResource<T>>;

/** Where the panels of one page say what they hold that is not saved. Without a page above, nothing listens. */
export const UnsavedContext = createContext<Report>(() => undefined);

/**
 * Says that this panel holds a draft or an open confirmation, or is saving, so a live update does not replace it. The page
 * itself passes its own `report`, since it sits above the context it provides.
 */
export function useUnsaved(draft: boolean, saving: boolean, pageReport?: Report) {
  const place = useId();
  const panelReport = useContext(UnsavedContext);
  const report = pageReport ?? panelReport;
  const state = saving ? "saving" : draft ? "draft" : undefined;
  useEffect(() => {
    report(place, state);
    return () => report(place, undefined);
  }, [place, report, state]);
}

/**
 * Keeps one open page current under a live topic. With nothing unsaved the page follows along in place. While a panel holds
 * something unsaved, a change that `matters` waits in `resource.updateWaiting` until the member asks for it. An update that
 * arrives during a save is read after it, since it is usually that same save.
 */
export function useLivePage<T>(topic: CommunityLiveTopic, { follow }: Pick<Resource<T>, "follow">, matters: (fresh: T, shown: T) => boolean = () => true) {
  const places = useRef(new Map<string, Unsaved>());
  const missed = useRef(false);
  const read = useRef(() => undefined as void);
  useEffect(() => {
    read.current = () => {
      missed.current = [...places.current.values()].includes("saving");
      if (!missed.current) void follow((fresh, shown) => places.current.size > 0 && matters(fresh, shown));
    };
  });
  useCommunityLiveTopic(topic, () => read.current());
  const report = useCallback<Report>((place, state) => {
    if (state) places.current.set(place, state);
    else places.current.delete(place);
    if (missed.current) read.current();
  }, []);
  return useMemo(() => ({ report, unsaved: () => places.current.size > 0 }), [report]);
}

/**
 * Offers an update that is waiting behind unsaved work. It sits after the page's content and sticks to the bottom of the
 * screen, so it never moves what the member is working on. `focusAfter` takes the focus once the notice has gone.
 */
export function UpdateNotice({ message, resource, focusAfter }: {
  message: string;
  resource: Pick<Resource<unknown>, "updateWaiting" | "refreshing" | "refresh">;
  focusAfter?: RefObject<HTMLElement>;
}) {
  return <div className="live-update" role="status">
    {resource.updateWaiting && <Notice className="row spread">
      <span>{message}</span>
      <Button type="button" variant="quiet" aria-label="Refresh to see the update" pending={resource.refreshing}
        onClick={() => void resource.refresh().then(() => focusAfter?.current?.focus({ preventScroll: true }))}>Refresh</Button>
    </Notice>}
  </div>;
}
