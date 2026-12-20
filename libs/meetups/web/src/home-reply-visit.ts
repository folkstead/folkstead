import { createContext } from "react";
import type { MeetupDetail, MeetupReplyPriority } from "@folkstead/contracts/meetup";

export interface HomeReplyVisit {
  entry: MeetupReplyPriority;
  detail: MeetupDetail;
}

/** Home owns the visit so an access check can close a sheet without forgetting a saved answer. */
export const HomeReplyVisitContext = createContext<{ current: HomeReplyVisit | undefined } | undefined>(undefined);
