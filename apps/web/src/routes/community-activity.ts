import { useEffect } from "react";
import { apiAction, communityPath, jsonPost } from "#platform/web";

const interactions = ["pointerdown", "keydown", "click", "wheel"] as const;

export function useCommunityActivity(communityId: string, timeZone: string, activityClaim: string | undefined) {
  useEffect(() => {
    if (!activityClaim) return;
    const controller = new AbortController();
    const { signal } = controller;
    const formatter = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    let lastReport = -Infinity;
    let lastDay = "";

    function report(event?: Event) {
      if (event?.isTrusted === false || document.visibilityState !== "visible" || !document.hasFocus()) return;
      const now = performance.now();
      const day = formatter.format(new Date());
      if (day === lastDay && now - lastReport < 60_000) return;
      lastReport = now;
      lastDay = day;
      void apiAction(communityPath(communityId) + "/members/me/activity", {
        ...jsonPost({ activityClaim }), signal, keepalive: true,
      }).catch(() => {
        // A missed activity report should never interrupt community use.
      });
    }

    document.addEventListener("visibilitychange", report, { signal });
    window.addEventListener("focus", report, { signal });
    window.addEventListener("pageshow", report, { signal });
    for (const type of interactions) window.addEventListener(type, report, { signal, capture: true, passive: true });
    report();
    return () => controller.abort();
  }, [communityId, timeZone, activityClaim]);
}
