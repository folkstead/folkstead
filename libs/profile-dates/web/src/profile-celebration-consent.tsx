import { useContext, useState } from "react";
import { celebrationConsentSchema } from "#profile-dates/contracts";
import type { SelfProfileDates } from "#profile-dates/contracts";
import { InlineError } from "@folkstead/ui/controls";
import { api, ApiError, communityPath, jsonPost, NoticeContext, useAction } from "#platform/web";

type Celebration = NonNullable<SelfProfileDates["celebration"]>;

const hint = "Posts a celebration in Community Chat on your milestones, so members can work out your date even if it is private. Posts already made stay.";

/** The member's own consent to be celebrated for the celebrated date. It saves on its own, apart from the date. */
export function CelebrationConsent({ communityId, celebration, onAccessDenied }: {
  communityId: string;
  celebration: Celebration;
  onAccessDenied: (error: unknown) => Promise<boolean>;
}) {
  const [consent, setConsent] = useState(celebration.consent);
  const [requested, setRequested] = useState(celebration.consent);
  const action = useAction();
  const notice = useContext(NoticeContext);
  const hintId = "celebration-hint-" + celebration.fieldId;

  function save(next: boolean) {
    setRequested(next);
    void action.run(async (isCurrent) => {
      try {
        const saved = await api(
          communityPath(communityId) + "/profile-dates/me/" + encodeURIComponent(celebration.fieldId) + "/celebration",
          celebrationConsentSchema, { ...jsonPost({ consent: next }), method: "PUT" },
        );
        if (!isCurrent()) return;
        setConsent(saved.consent);
        notice("Celebration choice saved.");
      } catch (error) {
        if (!isCurrent() || await onAccessDenied(error)) return;
        if (error instanceof ApiError && error.code === "PROFILE_CELEBRATION_UNAVAILABLE") {
          action.setStatus({ message: "This date is no longer celebrated. Refresh to see the latest.", fields: {} });
          return;
        }
        throw error;
      }
    });
  }

  return <div className="stack-tight">
    <label className="check check-row">
      <input type="checkbox" name="celebrate" checked={action.pending ? requested : consent} aria-describedby={hintId}
        disabled={action.pending} aria-busy={action.pending || undefined} onChange={(event) => save(event.target.checked)} />
      <span>Celebrate my milestones in Community Chat</span>
    </label>
    <p className="hint" id={hintId}>{hint}{celebration.celebrations === "off" && " Celebrations are paused in this community."}</p>
    <InlineError>{action.status.message}</InlineError>
  </div>;
}
