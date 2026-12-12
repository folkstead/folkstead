import { useEffect, useState } from "react";
import { chatUnreadSummarySchema } from "../../../../../libs/contracts/src/chat";
import { api, communityPath } from "../../api";
import { refreshDirectUnread, useDirectInbox } from "./direct-inbox";

const changed = new EventTarget();
let recountTimer: ReturnType<typeof setTimeout> | undefined;

/** Tells the Chat navigation badge that a read position moved, so it can recount without waiting for focus. */
export function chatUnreadChanged() {
  clearTimeout(recountTimer);
  recountTimer = setTimeout(() => changed.dispatchEvent(new Event("change")), 400);
}

/**
 * The total for the Chat navigation item: unread messages in Community Chat and Announcements plus unread direct
 * messages in unmuted conversations. It recounts on arrival, on every page change, on focus, and when a Chat page
 * says a read position moved; Chat pages also push live direct-message changes into it.
 */
export function useChatNavUnread(communityId: string, location: string) {
  const [shared, setShared] = useState(0);
  const direct = useDirectInbox(communityId).unread ?? 0;
  useEffect(() => {
    setShared(0);
  }, [communityId]);
  useEffect(() => {
    const controller = new AbortController();
    const recount = () => {
      void api(communityPath(communityId) + "/chat/unread", chatUnreadSummarySchema, { cache: "no-store", signal: controller.signal }).then((summary) => {
        if (!controller.signal.aborted) setShared(summary.announcements + summary.community);
      }).catch(() => undefined);
      void refreshDirectUnread(communityId, controller.signal);
    };
    const visible = () => { if (document.visibilityState === "visible") recount(); };
    recount();
    window.addEventListener("focus", recount);
    document.addEventListener("visibilitychange", visible);
    changed.addEventListener("change", recount);
    return () => {
      controller.abort();
      window.removeEventListener("focus", recount);
      document.removeEventListener("visibilitychange", visible);
      changed.removeEventListener("change", recount);
    };
  }, [communityId, location]);
  return shared + direct;
}
