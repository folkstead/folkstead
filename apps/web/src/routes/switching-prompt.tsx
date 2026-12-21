import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { switchingPromptClaimSchema } from "@folkstead/contracts/community";
import type { CommunityView } from "@folkstead/contracts/community";
import { Toast } from "@folkstead/ui/controls";
import { usePhone } from "@folkstead/ui/media-query";
import { usePageTitleHandoff } from "@folkstead/ui/page-title";
import type { PageTitleStore } from "@folkstead/ui/page-title";
import { api, useNotice } from "#platform/web";

function subscribeVisibility(changed: () => void) {
  document.addEventListener("visibilitychange", changed);
  return () => document.removeEventListener("visibilitychange", changed);
}

const isVisible = () => document.visibilityState === "visible";

export function CommunityNotice({ accountId, current, titles, notice, inSetup }: {
  accountId: string | undefined;
  current: CommunityView | undefined;
  titles: PageTitleStore;
  notice: string;
  inSetup: boolean;
}) {
  const handoff = usePageTitleHandoff(titles);
  const phone = usePhone();
  // On a phone, a way back replaces the community name. Setup takes priority at every width.
  if (!accountId || !current || !handoff || inSetup || (phone && (handoff.back || handoff.ancestors?.length))) {
    return <Toast>{notice}</Toast>;
  }
  return <SwitchingNotice key={accountId + "/" + current.id} id={current.id} name={current.name} fallback={notice}
    pending={current.switchingPromptPending === true} />;
}

function SwitchingNotice({ id, name, fallback, pending }: { id: string; name: string; fallback: string; pending: boolean }) {
  const { notice, setNotice } = useNotice();
  const [arrivalNotice] = useState(fallback);
  const [claimed, setClaimed] = useState(false);
  const request = useRef<AbortController>();
  const announced = useRef(false);
  const visible = useSyncExternalStore(subscribeVisibility, isVisible);

  // The claim belongs to this mounted arrival. A refetch can drop the pending flag
  // as soon as the server consumes it, even before the reply arrives.
  useEffect(() => () => {
    request.current?.abort();
    request.current = undefined;
  }, []);

  useEffect(() => {
    if (!pending || !visible || request.current) return;
    // Let React settle effects before sending a claim that can only succeed once.
    const start = window.setTimeout(() => {
      if (!isVisible()) return;
      const controller = new AbortController();
      request.current = controller;
      void api(`/api/me/communities/${encodeURIComponent(id)}/switching-prompt`, switchingPromptClaimSchema, {
        method: "POST", signal: controller.signal,
      }).then(({ show }) => {
        if (show && !controller.signal.aborted) setClaimed(true);
      }).catch(() => {
        // The hint is optional. A failed claim never prevents arrival.
      });
    }, 0);
    return () => window.clearTimeout(start);
  }, [id, pending, visible]);

  useEffect(() => {
    if (!claimed || !visible || announced.current) return;
    announced.current = true;
    setNotice(`You’re now in ${name}. Switch communities from its name at the top.`);
  }, [claimed, name, setNotice, visible]);

  // The hint can replace setup completion. Feedback for a subsequent action takes priority.
  return <Toast>{fallback && fallback !== arrivalNotice ? fallback : notice || fallback}</Toast>;
}
