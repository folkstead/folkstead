import { useContext, useState } from "react";
import { celebrationConsentSchema } from "#profile-dates/contracts";
import type { SelfProfileDates } from "#profile-dates/contracts";
import { Button, InlineError } from "@folkstead/ui/controls";
import { api, ApiError, communityPath, jsonPost, NoticeContext, useAction } from "#platform/web";

type Celebration = NonNullable<SelfProfileDates["celebration"]>;

const hint = "Posts a celebration in Community Chat on your milestones, so members can work out your date even if it is private. Posts already made stay.";

/** The member's own consent to be celebrated for the celebrated date. It saves on its own, apart from the date. */
export function CelebrationConsent({ communityId, celebration, hasDate, disabled, onPending, onSaved, onUnconfirmed, onRefresh, onAccessDenied }: {
  communityId: string;
  celebration: Celebration;
  hasDate: boolean;
  disabled: boolean;
  onPending: (pending: boolean) => void;
  onSaved: (consent: boolean) => void;
  onUnconfirmed: () => void;
  onRefresh: (() => void) | undefined;
  onAccessDenied: (error: unknown) => Promise<boolean>;
}) {
  const { consent } = celebration;
  const [requested, setRequested] = useState(celebration.consent);
  const action = useAction();
  const notice = useContext(NoticeContext);
  const hintId = "celebration-hint-" + celebration.fieldId;

  function save(next: boolean) {
    setRequested(next);
    onPending(true);
    void action.run(async (isCurrent) => {
      try {
        const saved = await api(
          communityPath(communityId) + "/profile-dates/me/" + encodeURIComponent(celebration.fieldId) + "/celebration",
          celebrationConsentSchema, { ...jsonPost({ consent: next }), method: "PUT" },
        );
        if (!isCurrent()) return;
        onSaved(saved.consent);
        notice("Celebration choice saved.");
      } catch (error) {
        if (!isCurrent() || await onAccessDenied(error)) return;
        if (error instanceof ApiError && error.code === "PROFILE_CELEBRATION_UNAVAILABLE") {
          action.setStatus({ message: "This date is no longer celebrated. Refresh to see the latest.", fields: {} });
          return;
        }
        if (!(error instanceof ApiError) || error.status >= 500) {
          onUnconfirmed();
          return;
        }
        throw error;
      } finally {
        onPending(false);
      }
    });
  }

  return <div className="panel stack-tight profile-celebration">
    <h3>Chat Celebrations</h3>
    <p className="hint" id={hintId}>{hint}</p>
    <label className="check check-row">
      <input type="checkbox" name="celebrate" checked={action.pending ? requested : consent} aria-describedby={hintId}
        disabled={action.pending || disabled} aria-busy={action.pending || undefined} onChange={(event) => save(event.target.checked)} />
      <span>Celebrate my milestones in Community Chat</span>
    </label>
    <p className="hint">This saves separately and uses your saved date. {consent && !hasDate
      ? "Celebrations will start when you save a date." : "Changing or clearing the date leaves this choice in place."}</p>
    <InlineError>{onRefresh ? "We couldn’t confirm this choice. Refresh your profile to check it." : action.status.message}</InlineError>
    {onRefresh && <Button type="button" variant="secondary" onClick={onRefresh}>Refresh</Button>}
  </div>;
}
