import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { switchingPromptClaimSchema } from "@folkstead/contracts/community";
import type { CommunityView } from "@folkstead/contracts/community";
import { Toast } from "@folkstead/ui/controls";
import { usePhone } from "@folkstead/ui/media-query";
import { usePageTitleHandoff } from "@folkstead/ui/page-title";
import type { PageTitleStore } from "@folkstead/ui/page-title";
import { api } from "#platform/web";

function subscribeActivity(changed: () => void) {
  document.addEventListener("visibilitychange", changed);
  window.addEventListener("focus", changed);
  window.addEventListener("blur", changed);
  return () => {
    document.removeEventListener("visibilitychange", changed);
    window.removeEventListener("focus", changed);
    window.removeEventListener("blur", changed);
  };
}

const isActive = () => document.visibilityState === "visible" && document.hasFocus();

export function CommunityNotice({ accountId, current, titles, notice, inSetup }: {
  accountId: string | undefined;
  current: CommunityView | undefined;
  titles: PageTitleStore;
  notice: string;
  inSetup: boolean;
}) {
  const handoff = usePageTitleHandoff(titles);
  const phone = usePhone();
  if (!accountId || !current) return <Toast>{notice}</Toast>;
  // Home removes its header while checking access. Keep the claim mounted for
  // this arrival and wait for the same page to offer the community name again.
  const nameBar = Boolean(handoff && !inSetup && !(phone && (handoff.back || handoff.ancestors?.length)));
  return <SwitchingNotice key={accountId + "/" + current.id + "/" + current.membership.role}
    id={current.id} name={current.name} fallback={notice} pending={current.switchingPromptPending === true} nameBar={nameBar} />;
}

function SwitchingNotice({ id, name, fallback, pending, nameBar }: {
  id: string; name: string; fallback: string; pending: boolean; nameBar: boolean;
}) {
  const arrivalNotice = useRef(fallback);
  const [claimed, setClaimed] = useState(false);
  const [expired, setExpired] = useState(false);
  const request = useRef<AbortController>();
  const remaining = useRef(4_000);
  const active = useSyncExternalStore(subscribeActivity, isActive);
  const eligible = active && nameBar;

  // The claim belongs to this mounted arrival. A refetch can drop the pending flag
  // as soon as the server consumes it, even before the reply arrives.
  useEffect(() => () => {
    request.current?.abort();
    request.current = undefined;
  }, []);

  useEffect(() => {
    if (!pending || !eligible || request.current) return;
    // Let React settle effects before sending a claim that can only succeed once.
    const start = window.setTimeout(() => {
      if (!isActive()) return;
      const controller = new AbortController();
      request.current = controller;
      arrivalNotice.current = fallback;
      void api(`/api/me/communities/${encodeURIComponent(id)}/switching-prompt`, switchingPromptClaimSchema, {
        method: "POST", signal: controller.signal,
      }).then(({ show }) => {
        if (show && !controller.signal.aborted) setClaimed(true);
      }).catch(() => {
        // The hint is optional. A failed claim never prevents arrival.
      });
    }, 0);
    return () => window.clearTimeout(start);
  }, [id, pending, eligible, fallback]);

  // Count only time when the hint can be read in this arrival.
  const showing = claimed && eligible && !expired;
  useEffect(() => {
    if (!showing) return;
    const started = performance.now();
    const timer = window.setTimeout(() => setExpired(true), remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (performance.now() - started));
    };
  }, [showing]);

  // The hint can replace setup completion. Feedback for a subsequent action takes priority.
  return <Toast>{showing && (!fallback || fallback === arrivalNotice.current)
    ? `You’re now in ${name}. Switch communities from its name at the top.`
    : fallback}</Toast>;
}
