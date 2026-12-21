import { useContext, useEffect, useId, useRef, useState } from "react";
import { notificationClockSchema, notificationTimingSchema } from "@folkstead/contracts/notifications";
import type { NotificationTiming, NotificationTimingUpdate } from "@folkstead/contracts/notifications";
import { Button, Field, InlineError, Notice, Spinner } from "@folkstead/ui/controls";
import { api, jsonPost, localZone, NoticeContext } from "#platform/web";
import type { useAction } from "#platform/web";
import { pushDevicePath } from "./browser-push";

export type QuietHours = NonNullable<NotificationTiming["quietHours"]>;
type TimingChange = Pick<NotificationTimingUpdate, "quietHours" | "pauseHours">;
const defaultHours = { from: "22:00", until: "08:00" };
const saveError = "We couldn’t save notification timing. Try again.";

export function formatNotificationClock(value: string) {
  const date = new Date(`2000-01-01T${value}:00Z`);
  return new Intl.DateTimeFormat(undefined, { timeStyle: "short", timeZone: "UTC" }).format(date);
}

export function quietHoursError({ from, until }: QuietHours) {
  if (!notificationClockSchema.safeParse(from).success || !notificationClockSchema.safeParse(until).success) {
    return "Enter a start and end time.";
  }
  if (from === until) return "Choose two different times.";
}

export function DeviceTiming({ endpoint, initial, draft, setDraft, action, busy, reload }: {
  endpoint: string;
  initial: NotificationTiming;
  draft: QuietHours | undefined;
  setDraft: (hours: QuietHours | undefined) => void;
  action: ReturnType<typeof useAction>;
  busy: boolean;
  reload: () => void;
}) {
  const setNotice = useContext(NoticeContext);
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  const hintId = useId();
  const errorId = useId();
  const [saved, setSaved] = useState<{ timing: NotificationTiming; base: NotificationTiming }>();
  const [failed, setFailed] = useState<TimingChange>();
  const [expired, setExpired] = useState<string>();
  const timing = saved?.base === initial ? saved.timing : initial;
  const quiet = draft ?? timing.quietHours;
  const until = timing.pausedUntil;
  const paused = until !== null && until !== expired && Date.parse(until) > Date.now();
  const clockError = draft && quietHoursError(draft);

  useEffect(() => {
    if (until === null) return;
    const timer = window.setTimeout(() => setExpired(until), Math.max(0, Date.parse(until) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [until]);

  function save(change: TimingChange, retrying = false) {
    void action.run(async (isCurrent) => {
      if (!retrying) setFailed(undefined);
      try {
        const timing = await api(`${pushDevicePath}/timing`, notificationTimingSchema, {
          ...jsonPost({ ...change, endpoint, timeZone: localZone() }), method: "PUT",
        });
        if (!isCurrent()) return;
        setSaved({ base: initial, timing });
        if (change.quietHours !== undefined) setDraft(undefined);
        if (document.activeElement === retry.current) title.current?.focus();
        setFailed(undefined);
        setNotice(change.quietHours !== undefined ? "Quiet hours saved." : change.pauseHours === null ? "Notifications resumed." : "Notifications paused.");
        reload();
      } catch (error) {
        if (!isCurrent()) return;
        setFailed(change);
        throw error;
      }
    }, saveError);
  }

  function edit(next: QuietHours) {
    setDraft(next);
    setFailed(undefined);
    action.setStatus({ message: "", fields: {} });
    if (!quietHoursError(next)) {
      save({ quietHours: next });
    }
  }

  function toggleQuiet(on: boolean) {
    setDraft(undefined);
    save({ quietHours: on ? defaultHours : null });
  }

  return <section className="notification-timing stack-tight" aria-labelledby={titleId} aria-busy={action.pending || undefined}>
    <div className="notification-pair">
      <h3 id={titleId} ref={title} tabIndex={-1}>Notification Timing</h3>
      <div className="notification-status">{action.pending && <Spinner label="Saving notification timing" />}</div>
    </div>
    <label className="check check-row notification-check">
      <input type="checkbox" role="switch" checked={timing.quietHours !== null} disabled={busy} aria-describedby={hintId}
        onChange={(event) => toggleQuiet(event.currentTarget.checked)} />
      <span>Quiet hours</span>
    </label>
    <p id={hintId} className="hint">Skip alerts during these hours each day in this device’s local time.</p>
    {quiet && <div className="notification-timing-times">
      <Field label="From" controlProps={{ type: "time", value: quiet.from, disabled: busy, "aria-invalid": Boolean(clockError) || undefined,
        "aria-describedby": clockError ? errorId : undefined, onChange: (event) => edit({ ...quiet, from: event.currentTarget.value }) }} />
      <Field label="Until" controlProps={{ type: "time", value: quiet.until, disabled: busy, "aria-invalid": Boolean(clockError) || undefined,
        "aria-describedby": clockError ? errorId : undefined, onChange: (event) => edit({ ...quiet, until: event.currentTarget.value }) }} />
    </div>}
    {clockError && <InlineError id={errorId}>{clockError}
      {timing.quietHours && <> Your saved quiet hours still apply from {formatNotificationClock(timing.quietHours.from)} to {formatNotificationClock(timing.quietHours.until)}.</>}
    </InlineError>}
    <fieldset className="stack-tight">
      <legend>Pause notifications</legend>
      <div className="row">
        <Button type="button" variant="secondary" disabled={busy} onClick={() => save({ pauseHours: 1 })}>1 hour</Button>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => save({ pauseHours: 24 })}>24 hours</Button>
        {paused && <Button type="button" variant="quiet" disabled={busy} onClick={() => save({ pauseHours: null })}>Resume now</Button>}
      </div>
      <div aria-live="polite">{paused && <p className="hint">Paused until <time dateTime={until}>
        {new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(Date.parse(until))}
      </time></p>}</div>
    </fieldset>
    {failed && <Notice tone="danger" className="stack-tight">
      <p>{saveError}</p>
      <div><Button ref={retry} type="button" variant="secondary" pending={action.pending} aria-disabled={busy}
        onClick={() => { if (!busy) save(failed, true); }}>Try again</Button></div>
    </Notice>}
  </section>;
}
