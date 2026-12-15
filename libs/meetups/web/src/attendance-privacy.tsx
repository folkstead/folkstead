import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { attendanceSharingSchema } from "#meetups/contracts";
import type { AttendanceSharing } from "#meetups/contracts";
import type { MemberSettingPart } from "#platform/web";
import { api, communityPath, PrivacySetting } from "#platform/web";

const sharingPath = (communityId: string) => communityPath(communityId) + "/attendance-sharing/me";

export function AttendancePrivacySetting({ community, initial, onAccessDenied }: {
  community: Community;
  initial: AttendanceSharing;
  onAccessDenied: () => void | Promise<void>;
}) {
  const notices = hasFeature(community, "attendance-notices") ? ", and in Chat attendance notices" : "";
  return <PrivacySetting path={sharingPath(community.id)} name="showAttendance" initial={initial} onAccessDenied={onAccessDenied}
    label="Show my name on Meetups I’m attending"
    hint={`Members of ${community.name} see your name on Meetups you’ve said Yes or Maybe to${notices}. Other communities aren’t affected.`}
    confirmation={(shown) => shown ? "Your name will show on Meetups you’re attending." : "Your name is hidden on Meetups you’re attending."} />;
}

/** The setting's loader and panel. The shell declares the setting, with its id and feature. */
export const attendancePrivacyPart: MemberSettingPart<AttendanceSharing> = {
  load: (communityId, signal) => api(sharingPath(communityId), attendanceSharingSchema, { signal, cache: "no-store" }),
  Panel: AttendancePrivacySetting,
};
