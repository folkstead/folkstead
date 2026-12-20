import { useContext, useState } from "react";
import type { Community } from "@folkstead/contracts/community";
import { availableToCallSettingSchema, saveAvailableToCallSchema } from "#usual-times/contracts";
import type { AvailableToCallSetting as Setting } from "#usual-times/contracts";
import type { MemberSettingPart } from "#platform/web";
import { InlineError, SectionHeading } from "@folkstead/ui/controls";
import { AccountSettingsLink, accessDenied, api, ApiError, communityPath, NoticeContext, useAction } from "#platform/web";
import { deviceTimeZone, putJson } from "./use-usual-times-save";

const failure = "We couldn’t save that. Try again.";
const usualTimesLink = (label: string) => <AccountSettingsLink to="/account/usual-times">{label}</AccountSettingsLink>;

/** Edit Profile's switch for the badge in one community. It saves on change; the setting loads with the page. */
export function AvailableToCallSetting({ community, initial, onAccessDenied }: {
  community: Community;
  initial: Setting;
  onAccessDenied?: () => void | Promise<void>;
}) {
  const [snapshot, setSnapshot] = useState<{ base: Setting; data: Setting }>();
  const setting = snapshot?.base === initial ? snapshot.data : initial;
  const action = useAction();
  const notice = useContext(NoticeContext);
  const blockedOn = !setting.on && !setting.hasUsualTimes;

  function change(on: boolean) {
    void action.run(async (isCurrent) => {
      try {
        const zone = deviceTimeZone();
        const body = saveAvailableToCallSchema.parse(zone ? { on, timeZone: zone } : { on });
        const data = await api(communityPath(community.id) + "/available-to-call/me", availableToCallSettingSchema, putJson(body));
        if (!isCurrent()) return;
        setSnapshot({ base: initial, data });
        notice(data.on ? "Available to call turned on." : "Available to call turned off.");
      } catch (error) {
        if (!isCurrent()) return;
        if (error instanceof ApiError && error.status === 409 && error.code === "USUAL_TIMES_REQUIRED") {
          setSnapshot({ base: initial, data: { on: false, hasUsualTimes: false } });
          return;
        }
        if (accessDenied(error)) {
          await onAccessDenied?.();
          return;
        }
        throw error;
      }
    }, failure);
  }

  return (
    <section className="panel stack" aria-busy={action.pending}>
      <SectionHeading><h2>Available to Call</h2></SectionHeading>
      <label className="check-row">
        <input type="checkbox" checked={setting.on} disabled={action.pending || blockedOn} onChange={(event) => change(event.target.checked)} />
        Show when I’m available to call
      </label>
      {setting.hasUsualTimes ? <>
        <p className="hint">Members of {community.name} see an Available to call badge by your name during your usual times. They never see the times. Other communities are not affected.</p>
        <p className="hint">Your usual times use the time zone of the device you saved them on. {usualTimesLink("Update usual times")}</p>
      </> : <p className="hint">{setting.on ? "Your badge is hidden until you set usual times." : "Set your usual times first. The badge follows them."} {usualTimesLink("Set usual times")}</p>}
      <InlineError>{action.status.message}</InlineError>
    </section>
  );
}

/** The setting's loader and panel. The shell declares the setting, with its id and feature. */
export const availableToCallPart: MemberSettingPart<Setting> = {
  load: (communityId, signal) => api(communityPath(communityId) + "/available-to-call/me", availableToCallSettingSchema, { signal, cache: "no-store" }),
  Panel: AvailableToCallSetting,
};
