import type { RefObject } from "react";
import type { Community } from "@folkstead/contracts/community";

/** What one Home card shows: Home's one request is loading, it failed (`retrying` while a retry runs), or the area's own data arrived. */
export type HomeLoad<Data> = { status: "loading" } | { status: "error"; retrying: boolean } | { status: "ready"; data: Data };

/** What Home hands a card that reads its area's data. The area's web code types `Data` from its own schema. */
export interface HomeCardProps<Data> {
  community: Community;
  load: HomeLoad<Data>;
  /** Reloads Home's request, for the card's "Try again". */
  onRetry: () => void;
  /** The area's data changed on the server, so Home reads it again without hiding what it shows. */
  onChanged: () => void;
  /** The server refused a request: Home checks the member's access again, then reads again. */
  onDenied: () => void;
  /** A heading a card can send focus to when it removes the control that had it. The first meetup card puts it on its own heading. */
  focusFallback: RefObject<HTMLHeadingElement>;
}
