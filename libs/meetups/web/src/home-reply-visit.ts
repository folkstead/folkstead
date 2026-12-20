import { createContext } from "react";
import type { MeetupDetail, MeetupReplyPriority } from "@folkstead/contracts/meetup";

export interface HomeReplyVisit {
  entry: MeetupReplyPriority;
  detail: MeetupDetail;
  pinned: boolean;
}

/** Home owns the visit so an access check can close a sheet without forgetting a saved answer. */
export interface HomeReplyMemory {
  current: HomeReplyVisit | undefined;
  excluded: Set<string>;
}
export const HomeReplyVisitContext = createContext<HomeReplyMemory | undefined>(undefined);
