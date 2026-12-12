import { useContext } from "react";
import { saveUsualTimesSchema, selfUsualTimesSchema } from "../../../../../libs/contracts/src/usual-times";
import type { SelfUsualTimes, UsualTimeSlot } from "../../../../../libs/contracts/src/usual-times";
import { api, ApiError, jsonPost } from "../../api";
import { NoticeContext, useAction } from "../../state";

export const usualTimesCopy = {
  title: "When Are You Usually Free?",
  summary: "A rough guide is fine. It helps organizers pick times that suit more people.",
  scope: "These times apply in every community you belong to.",
  privacy: "Organizers see how many members a time suits, never who.",
  saved: "Usual times saved.",
};
const failure = "We couldn’t save your usual times. Try again.";

/** Usual times belong to the signed-in account, not to a community. */
export const usualTimesPath = "/api/account/usual-times";
export const putJson = (body: object): RequestInit => ({ ...jsonPost(body), method: "PUT" });

/** Replaces the whole grid, so a retry is safe. A lost session goes to `onSignedOut`, which re-checks the session. */
export function useSaveUsualTimes(onSignedOut: () => void | Promise<void>) {
  const action = useAction();
  const notice = useContext(NoticeContext);
  return {
    pending: action.pending,
    error: action.status.message,
    save(slots: UsualTimeSlot[], saved: (result: SelfUsualTimes) => void) {
      void action.run(async (isCurrent) => {
        try {
          const result = await api(usualTimesPath, selfUsualTimesSchema, putJson(saveUsualTimesSchema.parse({ slots })));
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
