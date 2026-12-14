import { useEffect } from "react";
import { isDirectNotificationPath } from "@folkstead/contracts/notification-path";
import { apiAction, jsonPost } from "#platform/web";
import { currentPushSubscription, pushDevicePath } from "./browser-push";

export function usePushFocus(pathname: string, accountId: string | undefined) {
  useEffect(() => {
    const path = pathname.replace(/\/$/, "");
    if (accountId === undefined || !isDirectNotificationPath(path) || !window.crypto?.randomUUID) return;
    let active = true;
    let endpoint: string | undefined;
    const tabId = crypto.randomUUID();
    let revision = 0;
    let reported: string | null = null;
    function send(next: string | null) {
      if (!endpoint || (next === null && reported === null)) return;
      reported = next;
      const request = jsonPost({ endpoint, tabId, path: next, revision: revision++ });
      void apiAction(`${pushDevicePath}/focus`, { ...request, keepalive: next === null }).catch(() => undefined);
    }
    const report = () => send(document.hasFocus() && document.visibilityState === "visible" ? path : null);
    const clear = () => send(null);
    void currentPushSubscription().then((subscription) => {
      if (!active || !subscription) return;
      endpoint = subscription.endpoint;
      report();
    }).catch(() => undefined);
    const timer = window.setInterval(report, 8_000);
    window.addEventListener("focus", report);
    window.addEventListener("blur", clear);
    window.addEventListener("pagehide", clear);
    document.addEventListener("visibilitychange", report);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", report);
      window.removeEventListener("blur", clear);
      window.removeEventListener("pagehide", clear);
      document.removeEventListener("visibilitychange", report);
      clear();
    };
  }, [pathname, accountId]);
}
