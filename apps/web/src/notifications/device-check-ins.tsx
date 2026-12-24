import { useId, useLayoutEffect, useState } from "react";
import { checkInTimesSchema } from "@folkstead/contracts/notifications";
import type { CheckInTimes } from "@folkstead/contracts/notifications";
import { Button, Field, InlineError } from "@folkstead/ui/controls";

export function DeviceCheckIns({ initial, busy, pending, save, onDirty }: {
  initial: CheckInTimes | null;
  busy: boolean;
  pending: boolean;
  save: (times: CheckInTimes | null) => void;
  onDirty?: ((dirty: boolean) => void) | undefined;
}) {
  const title = useId();
  const help = useId();
  const errorId = useId();
  const [on, setOn] = useState(initial !== null);
  const [first, setFirst] = useState(initial?.[0] ?? "08:30");
  const [second, setSecond] = useState(initial?.[1] ?? "18:30");
  const times = checkInTimesSchema.safeParse([first, second]);
  const error = on && !times.success ? first === second && first !== "" ? "Choose two different times." : "Enter both times." : undefined;
  const changed = on ? first !== initial?.[0] || second !== initial?.[1] : initial !== null;
  useLayoutEffect(() => {
    onDirty?.(changed);
  }, [changed, onDirty]);
  useLayoutEffect(() => () => onDirty?.(false), [onDirty]);

  return <form className="notification-timing stack-tight" aria-labelledby={title} onSubmit={(event) => {
    event.preventDefault();
    if (busy || !changed) return;
    if (!on) save(null);
    else if (times.success) save(times.data);
  }}>
    <h3 id={title}>Daily Check-ins</h3>
    <label className="check check-row notification-check">
      <input type="checkbox" checked={on} disabled={busy} aria-describedby={help}
        onChange={(event) => setOn(event.currentTarget.checked)} />
      <span>Get daily check-ins</span>
    </label>
    <p id={help} className="hint">Participating communities can send a check-in at these times in your device’s local time.</p>
    {on && <div className="notification-timing-times">
      <Field label="First check-in" controlProps={{ type: "time", required: true, value: first, disabled: busy,
        "aria-describedby": error ? errorId : undefined, "aria-invalid": Boolean(error) || undefined,
        onChange: (event) => setFirst(event.currentTarget.value) }} />
      <Field label="Second check-in" controlProps={{ type: "time", required: true, value: second, disabled: busy,
        "aria-describedby": error ? errorId : undefined, "aria-invalid": Boolean(error) || undefined,
        onChange: (event) => setSecond(event.currentTarget.value) }} />
    </div>}
    {error && <InlineError id={errorId}>{error}</InlineError>}
    <div><Button type="submit" variant="secondary" pending={pending} disabled={busy || !changed || Boolean(error)}>Save check-ins</Button></div>
  </form>;
}
