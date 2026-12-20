import { useContext, useEffect, useState } from "react";
import { selfUsualTimesSchema } from "#usual-times/contracts";
import type { UsualTimesReminder } from "#usual-times/contracts";
import { Button, InlineError } from "@folkstead/ui/controls";
import { AccountSettingsLink, api, apiAction, NoticeContext, useAction } from "#platform/web";
import { usualTimesPath } from "./use-usual-times-save";

/**
 * A quiet card near a Meetup's reply that asks a member to set or confirm their usual times. `check` counts saved
 * answers; nothing is fetched until the first one, and the server decides whether a reminder is due.
 */
export function UsualTimesReminderLine({ check }: { check: number }) {
  const [reminder, setReminder] = useState<UsualTimesReminder | null>(null);
  const action = useAction();
  const notice = useContext(NoticeContext);

  useEffect(() => {
    if (check === 0) return;
    let current = true;
    api(usualTimesPath, selfUsualTimesSchema, { cache: "no-store" }).then((result) => {
      if (current) setReminder(result.reminder);
    }, () => undefined);
    return () => { current = false; };
  }, [check]);

  if (!reminder) return null;
  function answer(endpoint: "confirm" | "dismiss") {
    void action.run(async (isCurrent) => {
      await apiAction(usualTimesPath + "/" + endpoint, { method: "PUT" });
      if (!isCurrent()) return;
      setReminder(null);
      if (endpoint === "confirm") notice("Usual times confirmed.");
    }, "We couldn’t save that. Try again.");
  }
  return (
    <div className="panel stack-tight" role="group" aria-label="Usual times" aria-busy={action.pending}>
      <p className="hint">{reminder === "setup" ? "Tell organizers when you’re usually free." : "Are your usual times still right?"}</p>
      <InlineError>{action.status.message}</InlineError>
      <div className="row">
        {reminder === "setup" ? <>
          <Button asChild variant="quiet"><AccountSettingsLink to="/account/usual-times">Set usual times</AccountSettingsLink></Button>
          <Button type="button" variant="quiet" disabled={action.pending} onClick={() => answer("dismiss")}>Not now</Button>
        </> : <>
          <Button type="button" variant="quiet" disabled={action.pending} onClick={() => answer("confirm")}>Yes</Button>
          <Button asChild variant="quiet"><AccountSettingsLink to="/account/usual-times" aria-label="Update usual times">Update</AccountSettingsLink></Button>
        </>}
      </div>
    </div>
  );
}
