import { useContext } from "react";
import { saveUsualTimesSchema, selfUsualTimesSchema } from "#usual-times/contracts";
import type { SelfUsualTimes, UsualTimeSlot } from "#usual-times/contracts";
import { communityTimeZoneSchema } from "@folkstead/contracts/community";
import { api, ApiError, jsonPost, localZone, NoticeContext, useAction } from "#platform/web";

export const usualTimesCopy = {
  title: "When Are You Usually Free?",
  summary: "A rough guide is fine. It helps organizers pick times that suit more people.",
  scope: "These times apply in every community you belong to.",
  privacy: "Organizers see how many members a time suits, never who.",
  availableToCall: "If you show Available to call in a community, the badge follows these times.",
  carriedYes: "If an organizer moves a meetup to another time on the same day, your Yes stays when these times cover it. Others may guess you’re free then.",
  saved: "Usual times saved.",
};
const failure = "We couldn’t save your usual times. Try again.";

/** Usual times belong to the signed-in account, not to a community. */
export const usualTimesPath = "/api/account/usual-times";
/** The device's zone, or nothing when it is not a valid IANA zone, so a save never fails on it. */
export function deviceTimeZone() {
  const parsed = communityTimeZoneSchema.safeParse(localZone());
  return parsed.success ? parsed.data : undefined;
}
export const putJson = (body: object): RequestInit => ({ ...jsonPost(body), method: "PUT" });

/** Replaces the whole grid, so a retry is safe. A lost session goes to `onSignedOut`, which re-checks the session. */
export function useSaveUsualTimes(onSignedOut: () => void | Promise<void>) {
  const action = useAction();
  const notice = useContext(NoticeContext);
  return {
    pending: action.pending,
    error: action.status.message,
    clearError: () => action.setStatus({ message: "", fields: {} }),
    save(slots: UsualTimeSlot[], saved: (result: SelfUsualTimes) => void) {
      void action.run(async (isCurrent) => {
        try {
          const zone = deviceTimeZone();
          const result = await api(usualTimesPath, selfUsualTimesSchema, putJson(saveUsualTimesSchema.parse(zone ? { slots, timeZone: zone } : { slots })));
          if (!isCurrent()) return;
          saved(result);
          notice(usualTimesCopy.saved);
        } catch (error) {
          if (error instanceof ApiError && error.status === 401) {
            if (isCurrent()) await onSignedOut();
            return;
          }
          throw error;
        }
      }, failure);
    },
  };
}
