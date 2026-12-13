import { useContext, useState } from "react";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { attendanceSharingSchema } from "#meetups/contracts";
import type { AttendanceSharing, UpdateAttendanceSharing } from "#meetups/contracts";
import { Button, InlineError } from "@folkstead/ui/controls";
import { accessDenied, api, ApiError, communityPath, memberSetting, NoticeContext, useAction } from "#platform/web";

const sharingPath = (communityId: string) => communityPath(communityId) + "/attendance-sharing/me";

function putJson(body: UpdateAttendanceSharing): RequestInit {
  return { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

/** The member's own "Show my name on Meetups I'm attending" setting, shown in the Privacy section of their profile. */
export function AttendancePrivacySetting({ community, initial, onAccessDenied }: {
  community: Community;
  initial: AttendanceSharing;
  onAccessDenied?: () => void | Promise<void>;
}) {
  const [snapshot, setSnapshot] = useState<{ base: AttendanceSharing; data: AttendanceSharing }>();
  const [stale, setStale] = useState(false);
  const setting = snapshot?.base === initial ? snapshot.data : initial;
  const action = useAction();
  const notice = useContext(NoticeContext);
  const path = sharingPath(community.id);

  function change(shown: boolean) {
    setStale(false);
    void action.run(async (isCurrent) => {
      try {
        const data = await api(path, attendanceSharingSchema, putJson({ shown, expectedShown: setting.shown }));
        if (!isCurrent()) return;
        setSnapshot({ base: initial, data });
        notice(data.shown ? "Your name will show on Meetups you’re attending." : "Your name is hidden on Meetups you’re attending.");
      } catch (error) {
        if (!isCurrent()) return;
        if (accessDenied(error)) {
          await onAccessDenied?.();
          return;
        }
        if (error instanceof ApiError && error.status === 409) {
          setStale(true);
          return;
        }
        throw error;
      }
    }, "We couldn’t save that. Try again.");
  }

  function reload() {
    setStale(false);
    void action.run(async (isCurrent) => {
      try {
        const data = await api(path, attendanceSharingSchema, { cache: "no-store" });
        if (isCurrent()) setSnapshot({ base: initial, data });
      } catch (error) {
        if (!isCurrent()) return;
        if (accessDenied(error)) {
          await onAccessDenied?.();
          return;
        }
        throw error;
      }
    }, "We couldn’t reload that. Try again.");
  }

  return (
    <section id="privacy" className="panel stack" aria-busy={action.pending}>
      <h2>Privacy</h2>
      <label className="check-row">
        <input type="checkbox" name="showAttendance" checked={setting.shown} disabled={action.pending}
          onChange={(event) => change(event.target.checked)} />
        Show my name on Meetups I’m attending
      </label>
      <p className="hint">
        Members of {community.name} see your name on Meetups you’ve said Yes or Maybe to{hasFeature(community, "attendance-notices") ? ", and in Chat attendance notices" : ""}.
        Other communities aren’t affected.
      </p>
      <InlineError>{action.status.message}</InlineError>
      {stale && <div className="stack-tight">
        <InlineError>This setting changed somewhere else. Reload it before trying again.</InlineError>
        <div><Button type="button" variant="secondary" disabled={action.pending} onClick={reload}>Reload setting</Button></div>
      </div>}
    </section>
  );
}

/** Composed into the profile page by the app, so Profile never imports Meetups. Neither loaded nor shown while Attendee Names is off. */
export const attendancePrivacy = memberSetting({
  id: "attendance-privacy",
  feature: "attendee-names",
  load: (communityId, signal) => api(sharingPath(communityId), attendanceSharingSchema, { signal, cache: "no-store" }),
  Panel: AttendancePrivacySetting,
});
