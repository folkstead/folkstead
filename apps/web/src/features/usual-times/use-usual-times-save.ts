import { useContext } from "react";
import { saveUsualTimesSchema, selfUsualTimesSchema } from "../../../../../libs/contracts/src/usual-times";
import type { SelfUsualTimes, UsualTimeSlot } from "../../../../../libs/contracts/src/usual-times";
import { api, apiAction, ApiError, communityPath, jsonPost } from "../../api";
import { NoticeContext, useAction } from "../../state";

export const usualTimesCopy = {
  title: "When Are You Usually Free?",
  summary: "A rough guide is fine. It helps organizers pick times that suit more people.",
  privacy: "Organizers see how many members a time suits, never who.",
  saved: "Usual times saved.",
};
const failure = "We couldn’t save your usual times. Try again.";

export const usualTimesPath = (communityId: string) => communityPath(communityId) + "/usual-times/me";
const putJson = (body: object): RequestInit => ({ ...jsonPost(body), method: "PUT" });
export const isAccessLost = (error: unknown) => error instanceof ApiError && [401, 403, 404].includes(error.status);

/** Saves or dismisses the caller's own usual times; each call is a full replacement, so a retry is safe. */
export function useUsualTimesWrites(communityId: string, onAccessDenied: () => void | Promise<void>) {
  const action = useAction();
  const notice = useContext(NoticeContext);
  const path = usualTimesPath(communityId);

  function run(request: (isCurrent: () => boolean) => Promise<void>) {
    void action.run(async (isCurrent) => {
      try {
        await request(isCurrent);
      } catch (error) {
        if (isAccessLost(error)) {
          if (isCurrent()) await onAccessDenied();
          return;
        }
        throw error;
      }
    }, failure);
  }

  return {
    pending: action.pending,
    error: action.status.message,
    save(slots: UsualTimeSlot[], saved: (result: SelfUsualTimes) => void) {
      run(async (isCurrent) => {
        const result = await api(path, selfUsualTimesSchema, putJson(saveUsualTimesSchema.parse({ slots })));
        if (!isCurrent()) return;
        saved(result);
        notice(usualTimesCopy.saved);
      });
    },
    dismiss(dismissed: () => void) {
      run(async (isCurrent) => {
        await apiAction(path + "/prompt/dismiss", { method: "PUT" });
        if (isCurrent()) dismissed();
      });
    },
  };
}
