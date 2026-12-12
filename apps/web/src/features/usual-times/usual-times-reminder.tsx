import { Link } from "@tanstack/react-router";
import { useContext, useEffect, useState } from "react";
import { selfUsualTimesSchema } from "../../../../../libs/contracts/src/usual-times";
import type { UsualTimesReminder } from "../../../../../libs/contracts/src/usual-times";
import { Button } from "../../../../../libs/ui/src/controls";
import { api, apiAction } from "../../api";
import { NoticeContext, useAction } from "../../state";
import { usualTimesPath } from "./use-usual-times-save";

/**
 * A quiet line under the RSVP form that asks a member to set or confirm their usual times. `check` counts answered
 * RSVPs; nothing is fetched until the first one, and the server decides whether a reminder is due.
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
    <div className="stack-tight meetup-section" role="group" aria-label="Usual times" aria-busy={action.pending}>
      <p className="hint">{reminder === "setup" ? "Tell organizers when you’re usually free." : "Are your usual times still right?"}</p>
      {action.status.message && <p role="alert" className="error">{action.status.message}</p>}
      <div className="row">
        {reminder === "setup" ? <>
          <Button asChild variant="quiet"><Link to="/account/usual-times">Set usual times</Link></Button>
          <Button type="button" variant="quiet" disabled={action.pending} onClick={() => answer("dismiss")}>Not now</Button>
        </> : <>
          <Button type="button" variant="quiet" disabled={action.pending} onClick={() => answer("confirm")}>Yes</Button>
          <Button asChild variant="quiet"><Link to="/account/usual-times" aria-label="Update usual times">Update</Link></Button>
        </>}
      </div>
    </div>
  );
}
