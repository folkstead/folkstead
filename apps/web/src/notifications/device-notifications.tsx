import { meetupReminderLeadTimes } from "@folkstead/contracts/notifications";
import type { CheckInTimes, MeetupReminderMinutes, NotificationCategories } from "@folkstead/contracts/notifications";
import { useContext, useEffect, useLayoutEffect, useState } from "react";
import type { RefObject } from "react";
import { Button, ChevronIcon, Chip, Field, GlyphIcon, InlineError, Spinner } from "@folkstead/ui/controls";
import { NoticeContext, useAction, useLoad } from "#platform/web";
import { loadBrowserPush, turnPushOff, turnPushOn } from "./browser-push";
import { DeviceCheckIns } from "./device-check-ins";
import { DeviceTiming, formatNotificationClock, quietHoursError } from "./device-timing";
import type { QuietHours } from "./device-timing";

const guidance = {
  blocked: ["Notifications are blocked", "Allow notifications for Folkstead in your browser or device settings, then check again."],
  ios: ["Open Folkstead from your Home Screen", "In Safari, tap Share, then Add to Home Screen. If you see Open as Web App, leave it on. Open the new icon and sign in to turn on notifications."],
  android: ["Notifications aren’t available in the Android app yet.", "Open Folkstead in a supported browser to get alerts on this device."],
  unsupported: ["This browser can’t receive notifications.", "Open Folkstead in a browser that supports notifications."],
  "hosted-demo": ["Notifications are off in the hosted demo.", "This demo can’t send alerts to your device."],
  unavailable: ["Notifications are unavailable.", "Device alerts are turned off for this Folkstead site."],
} as const;

const options = [
  { key: "directMessages", label: "Direct messages", hint: "Get an alert when someone messages you and you’re away from that conversation." },
  { key: "communityChat", label: "Community Chat", hint: "Get one alert for new messages posted close together." },
  { key: "announcements", label: "Announcements", hint: "Get an alert when a new announcement is posted." },
  { key: "reactions", label: "Reactions", hint: "Get an alert when someone reacts to your message." },
  { key: "quickInvites", label: "Quick invites", hint: "Get alerts for new invites, responses to your invites, and changes to invites you’re interested in." },
  { key: "meetupInvitations", label: "Meetup invitations", hint: "Hear when someone proposes a Meetup or offers times to vote on." },
  { key: "meetupChanges", label: "Meetup changes", hint: "Hear when a Meetup you replied to is confirmed, changed, or cancelled." },
  { key: "meetupReplies", label: "Replies to your Meetup", hint: "Hear when members reply to a Meetup you organize." },
  { key: "meetupReminders", label: "Meetup reminders", hint: "Get a reminder before a confirmed Meetup you said Yes to." },
] as const satisfies readonly { key: keyof NotificationCategories; label: string; hint: string }[];

type DeviceMode = "available" | "hosted-demo" | "unavailable";
type DeviceStatus = "On" | "Off" | "Paused" | "Quiet hours" | "Blocked" | "Unavailable";

export interface DeviceDelivery {
  status: DeviceStatus | undefined;
  count: string;
  message: string;
  categories: NotificationCategories | undefined;
}

export interface NotificationEditing {
  pending: boolean;
  dirty: boolean;
  blocked: boolean;
}

const deliveryMessages: Record<DeviceStatus, string> = {
  On: "", Off: "Alerts are off on this device.", Paused: "Notifications are paused on this device.",
  "Quiet hours": "Quiet hours are in effect on this device.", Blocked: "Permission is blocked on this device.",
  Unavailable: "Alerts are unavailable on this device.",
};

export function useNotificationDevice(mode: DeviceMode) {
  const device = useLoad(loadBrowserPush, { key: "browser-push", enabled: mode === "available", refreshOnFocus: true });
  const current = device.data?.availability === "available" ? device.data : undefined;
  const reason: keyof typeof guidance | undefined = mode !== "available" ? mode
    : device.data?.availability !== "available" ? device.data?.availability : undefined;
  const [clock, setClock] = useState(Date.now);
  const pausedUntil = current?.on ? current.timing.pausedUntil : null;
  const quiet = current?.on ? current.timing.quietHours : null;

  useEffect(() => {
    if (!quiet && !pausedUntil) return;
    const now = Date.now();
    const minute = 60_000 - now % 60_000;
    const pause = pausedUntil ? Date.parse(pausedUntil) - now : 0;
    const timer = window.setTimeout(() => setClock(Date.now()), pause > 0 ? Math.min(minute, pause) : minute);
    return () => window.clearTimeout(timer);
  }, [clock, quiet, pausedUntil]);

  const now = new Date();
  const localTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const quietNow = quiet && (quiet.from < quiet.until ? localTime >= quiet.from && localTime < quiet.until
    : localTime >= quiet.from || localTime < quiet.until);
  const enabled = current && options.filter(({ key }) => current.categories[key]).length;
  const checkIns = Boolean(current?.checkInTimes);
  const status = reason ? reason === "blocked" ? "Blocked" : "Unavailable"
    : device.state.status === "error" ? "Unavailable"
    : !current ? undefined : !enabled && !checkIns ? "Off"
    : pausedUntil && Date.parse(pausedUntil) > now.getTime() ? "Paused" : quietNow ? "Quiet hours" : "On";
  const delivery: DeviceDelivery = {
    status,
    count: enabled === undefined ? "" : `This device allows ${enabled} of ${options.length} categories.`,
    message: status ? deliveryMessages[status] : "Checking whether this device can receive alerts.",
    categories: current?.categories,
  };
  const summary = [enabled === undefined ? "" : `${enabled} of ${options.length} categories on`, checkIns ? "Check-ins on" : "",
    status === "Blocked" ? "Permission needed" : "", status === "Quiet hours" && quiet ? `Quiet until ${formatNotificationClock(quiet.until)}` : ""]
    .filter(Boolean).join(" · ");
  return { device, current, reason, delivery, summary };
}

export function DeviceNotifications({ info, hasCheckIns, expanded, setExpanded, disclosure, onEditing }: {
  info: ReturnType<typeof useNotificationDevice>;
  hasCheckIns: boolean;
  expanded: boolean;
  setExpanded: (expanded: boolean) => void;
  disclosure: RefObject<HTMLButtonElement>;
  onEditing?: ((state: NotificationEditing) => void) | undefined;
}) {
  const { device, current, reason, delivery, summary } = info;
  const setNotice = useContext(NoticeContext);
  const action = useAction();
  const checkInAction = useAction();
  const timingAction = useAction();
  const [quietDraft, setQuietDraft] = useState<{ endpoint: string; hours: QuietHours }>();
  const [checkInsDirty, setCheckInsDirty] = useState(false);
  const [declined, setDeclined] = useState(false);
  const endpoint = current?.on ? current.subscription.endpoint : undefined;
  const draft = quietDraft?.endpoint === endpoint ? quietDraft?.hours : undefined;
  const pending = action.pending || checkInAction.pending || timingAction.pending || device.reloading;
  const busy = pending || device.state.status === "loading";
  const dirty = Boolean(draft) || checkInsDirty;
  const blocked = device.state.status !== "ready" && !reason || declined ||
    Boolean(action.status.message || checkInAction.status.message || timingAction.status.message);

  useLayoutEffect(() => {
    onEditing?.({ pending, dirty, blocked });
  }, [onEditing, pending, dirty, blocked]);

  function change(category: keyof NotificationCategories, label: string) {
    if (!current) return;
    const enabled = !current.categories[category];
    const categories = { ...current.categories, [category]: enabled };
    void action.run(async (isCurrent) => {
      let saved = true;
      if (current.checkInTimes || Object.values(categories).some(Boolean)) saved = await turnPushOn(current, { categories });
      else await turnPushOff(current);
      if (!isCurrent()) return;
      setDeclined(!saved);
      if (saved) setNotice(`${label} ${enabled ? "enabled" : "disabled"} on this device.`);
      device.reload();
    }, "We couldn’t change alerts on this device. Try again.");
  }

  function saveCheckIns(checkInTimes: CheckInTimes | null) {
    if (!current) return;
    void checkInAction.run(async (isCurrent) => {
      let saved = true;
      if (checkInTimes || Object.values(current.categories).some(Boolean)) {
        saved = await turnPushOn(current, { checkInTimes, ...(!current.on ? { categories: current.categories } : {}) });
      } else await turnPushOff(current);
      if (!isCurrent()) return;
      setDeclined(!saved);
      if (saved) setNotice(checkInTimes ? "Check-in times saved on this device." : "Daily check-ins turned off on this device.");
      device.reload();
    }, "We couldn’t save check-ins on this device. Try again.");
  }

  function changeReminder(minutes: MeetupReminderMinutes) {
    if (!current) return;
    void action.run(async (isCurrent) => {
      const saved = await turnPushOn(current, { meetupReminderMinutes: minutes });
      if (!isCurrent()) return;
      setDeclined(!saved);
      if (saved) setNotice("Meetup reminder timing saved.");
      device.reload();
    }, "We couldn’t save your Meetup reminder timing. Try again.");
  }

  const enabled = current && (current.checkInTimes !== null || Object.values(current.categories).some(Boolean));
  const offGuidance = current && !enabled && (Notification.permission === "default"
    ? "Your browser will ask for permission when you turn alerts on." : "Alerts are off on this device.");

  return <section className="panel notification-device" aria-labelledby="notification-device-heading">
    <h2 id="notification-device-heading">
      <button type="button" className="notification-disclosure" ref={disclosure} aria-label="This Device"
        aria-describedby="notification-device-summary" aria-expanded={expanded} aria-controls="notification-device-settings"
        onClick={() => setExpanded(!expanded)}>
        <span className="notification-device-icon"><GlyphIcon path="M5 1.5h6a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1ZM7.5 12h1" /></span>
        <span className="notification-disclosure-text"><span>This Device</span>
          <span className="meta notification-summary" id="notification-device-summary">
            {summary}{draft && quietHoursError(draft) && " · Review quiet hours"}
            {delivery.status && <span className="sr-only">. {delivery.status}.</span>}
          </span>
        </span>
        {delivery.status && <Chip tone={delivery.status === "On" ? "success" : undefined} aria-hidden="true">{delivery.status}</Chip>}
        <span className="notification-disclosure-icon">
          {busy ? <Spinner label="Updating device notifications" /> : <ChevronIcon />}
        </span>
      </button>
    </h2>
    <p className="sr-only" role="status" aria-atomic="true">{current?.on ? timingAction.status.message : ""}</p>
    {reason && <div className="notification-expanded stack-tight">
      <h3>{guidance[reason][0]}</h3><p className="hint">{guidance[reason][1]}</p>
      {reason === "blocked" && <div><Button type="button" variant="secondary" pending={device.reloading} onClick={device.reload}>Check again</Button></div>}
    </div>}
    {offGuidance && <p className="notification-expanded hint">{offGuidance} Muted conversations stay quiet.</p>}
    <div className="notification-expanded stack" id="notification-device-settings" hidden={!expanded} aria-busy={busy || undefined}>
      {reason && <p className="hint">Your community settings still apply on other devices.</p>}
      {current && !reason && <>
        <h3>Categories</h3>
        {options.map(({ key, label, hint }) => <div className="stack-tight" key={key}>
          <label className="check check-row notification-check">
            <span>{label}</span>
            <input type="checkbox" role="switch" checked={current.categories[key]} disabled={busy}
              onChange={() => change(key, label)} aria-describedby={`notification-${key}-hint`} />
          </label>
          <p id={`notification-${key}-hint`} className="hint">{hint}</p>
        </div>)}
        {current.categories.meetupReminders && <Field as="select" label="Remind me" controlProps={{
          value: current.meetupReminderMinutes, disabled: busy, onChange: (event) => {
            const value = meetupReminderLeadTimes.find((minutes) => String(minutes) === event.currentTarget.value);
            if (value !== undefined) changeReminder(value);
          }, children: meetupReminderLeadTimes.map((minutes) => <option key={minutes} value={minutes}>
            {minutes === 60 ? "1 hour before" : `${minutes} minutes before`}
          </option>),
        }} />}
        {enabled && <p className="hint">Alerts stop when you sign out on this device. Muted conversations stay quiet.</p>}
        {(hasCheckIns || current.checkInTimes) && <DeviceCheckIns key={JSON.stringify(current.checkInTimes)} initial={current.checkInTimes}
          busy={busy} pending={checkInAction.pending} save={saveCheckIns} onDirty={onEditing ? setCheckInsDirty : undefined} />}
        {checkInAction.status.message && <InlineError>{checkInAction.status.message}</InlineError>}
        {current.on && endpoint && <DeviceTiming key={endpoint} endpoint={endpoint} initial={current.timing} draft={draft}
          setDraft={(hours) => setQuietDraft(hours ? { endpoint, hours } : undefined)}
          action={timingAction} busy={busy} reload={device.reload} />}
      </>}
      <div><Button type="button" variant="secondary" onClick={() => {
        disclosure.current?.focus();
        setExpanded(false);
      }}>Done</Button></div>
    </div>
    {(device.state.status === "error" || action.status.message || (onEditing && declined && !reason)) && <div className="notification-expanded">
      {device.state.status === "error" && <InlineError>We couldn’t check alerts on this device. <Button variant="quiet" onClick={device.reload}>Try again</Button></InlineError>}
      {action.status.message && <InlineError>{action.status.message}</InlineError>}
      {onEditing && declined && !reason && <InlineError>Allow notifications on this device and try again, or skip this step.</InlineError>}
    </div>}
  </section>;
}
