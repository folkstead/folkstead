import { useEffect, useState } from "react";
import { switchingPromptClaimSchema } from "@folkstead/contracts/community";
import type { CommunityView } from "@folkstead/contracts/community";
import { Toast } from "@folkstead/ui/controls";
import { usePhone } from "@folkstead/ui/media-query";
import { usePageTitleHandoff } from "@folkstead/ui/page-title";
import type { PageTitleStore } from "@folkstead/ui/page-title";
import { api, useNotice } from "#platform/web";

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
  if (!accountId || !current?.switchingPromptPending || !handoff || inSetup || (phone && (handoff.back || handoff.ancestors?.length))) {
    return <Toast>{notice}</Toast>;
  }
  return <SwitchingNotice key={accountId + "/" + current.id} id={current.id} name={current.name} fallback={notice} />;
}

function SwitchingNotice({ id, name, fallback }: { id: string; name: string; fallback: string }) {
  const { notice, setNotice } = useNotice();
  const [arrivalNotice] = useState(fallback);
  useEffect(() => {
    const controller = new AbortController();
    // Let React settle effects before sending a claim that can only succeed once.
    const start = window.setTimeout(() => {
      void api(`/api/me/communities/${encodeURIComponent(id)}/switching-prompt`, switchingPromptClaimSchema, {
        method: "POST", signal: controller.signal,
      }).then(({ show }) => {
        if (show && !controller.signal.aborted) {
          setNotice(`You’re now in ${name}. Switch communities from its name at the top.`);
        }
      }).catch(() => {
        // The hint is optional. A failed claim never prevents arrival.
      });
    }, 0);
    return () => {
      window.clearTimeout(start);
      controller.abort();
    };
  }, [id, name, setNotice]);
  // The hint can replace setup completion. Feedback for a subsequent action takes priority.
  return <Toast>{fallback && fallback !== arrivalNotice ? fallback : notice || fallback}</Toast>;
}
