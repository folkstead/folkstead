import { Button, Spinner } from "@folkstead/ui/controls";
import { api, communityPath, jsonPost, useLoad } from "#platform/web";
import { windowFitSchema } from "#usual-times/contracts";
import type { WindowFit } from "#usual-times/contracts";

/** Changing any part of the resolved window clears the old result, including on an incomplete draft. */
export function useWindowFit(communityId: string, startAt: string | undefined, durationMinutes: number | undefined) {
  const path = communityPath(communityId) + "/suggested-times/window";
  return useLoad((signal) => api(path, windowFitSchema, { ...jsonPost({ startAt, durationMinutes }), signal, cache: "no-store" }), {
    key: JSON.stringify([path, startAt, durationMinutes]), enabled: startAt !== undefined && durationMinutes !== undefined,
  });
}

function count({ suits, membersKnown }: WindowFit) {
  return `Suits ${suits} of ${membersKnown} ${membersKnown === 1 ? "member" : "members"}`;
}

export function windowSummary(fit: WindowFit) {
  const unknown = fit.membersTotal - fit.membersKnown;
  if (!fit.membersKnown) return "Availability unknown";
  return count(fit) + (unknown ? " · " + unknown + " unknown" : "");
}

export function WholeMeetup({ fit, hint }: { fit: ReturnType<typeof useWindowFit>; hint: string }) {
  const { state, data } = fit;
  const unknown = data && data.membersTotal - data.membersKnown;
  return <div className="window-fit stack-tight" aria-live="polite" aria-busy={state.status === "loading" || fit.reloading}>
    <h3>Whole Meetup</h3>
    {state.status === "idle" && <p className="hint">{hint}</p>}
    {state.status === "loading" && <div className="window-fit-pending"><Spinner label="Checking usual times" /></div>}
    {state.status === "error" && <>
      <strong>Availability unavailable</strong>
      <p className="hint">You can still choose a time.</p>
      <Button type="button" variant="quiet" pending={fit.reloading} onClick={fit.reload}>Try again</Button>
    </>}
    {data && (data.membersKnown ? <>
      <strong>{count(data)}</strong>
      <span className="suggested-share" aria-hidden="true"><span style={{ width: `${100 * data.suits / data.membersKnown}%` }} /></span>
      <p className="hint">Counts the whole meetup for members who shared usual times with a saved time zone.
        {unknown ? ` Availability is unknown for ${unknown} ${unknown === 1 ? "other member" : "others"}.` : ""}</p>
      <p className="hint">Times in the same part of the day can tie.</p>
    </> : <>
      <strong>Availability unknown</strong>
      <p className="hint">{data.membersShared ? "No shared times have a usable time zone." : "Nobody has shared usual times."} You can still choose a time.</p>
    </>)}
  </div>;
}
