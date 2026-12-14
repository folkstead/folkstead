import { meetupReminderLeadTimes } from "@folkstead/contracts/notifications";
import type { CheckInTimes, MeetupReminderMinutes, NotificationCategories } from "@folkstead/contracts/notifications";
import { useContext } from "react";
import { Button, Chip, Field, InlineError, Spinner } from "@folkstead/ui/controls";
import { PanelHeading } from "@folkstead/ui/icons";
import { NoticeContext, useAction, useLoad } from "#platform/web";
import { loadBrowserPush, turnPushOff, turnPushOn } from "./browser-push";
import { DeviceCheckIns } from "./device-check-ins";
import { DeviceTiming } from "./device-timing";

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

export function DeviceNotifications({ mode, hasCheckIns }: { mode: "available" | "hosted-demo" | "unavailable"; hasCheckIns: boolean }) {
  const setNotice = useContext(NoticeContext);
  const device = useLoad(loadBrowserPush, { key: "browser-push", enabled: mode === "available", refreshOnFocus: true });
  const action = useAction();
  const checkInAction = useAction();
  const timingAction = useAction();
  const current = device.data?.availability === "available" ? device.data : undefined;
  const reason = mode !== "available" ? mode : device.data?.availability !== "available" ? device.data?.availability : undefined;
  const busy = action.pending || checkInAction.pending || timingAction.pending || device.reloading || device.state.status === "loading";

  function change(category: keyof NotificationCategories, label: string) {
    if (!current) return;
    const enabled = !current.categories[category];
    const categories = { ...current.categories, [category]: enabled };
    void action.run(async (isCurrent) => {
      let saved = true;
      if (current.checkInTimes || Object.values(categories).some(Boolean)) saved = await turnPushOn(current, { categories });
      else await turnPushOff(current);
      if (!isCurrent()) return;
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
      if (saved) setNotice(checkInTimes ? "Check-in times saved on this device." : "Daily check-ins turned off on this device.");
      device.reload();
    }, "We couldn’t save check-ins on this device. Try again.");
  }

  function changeReminder(minutes: MeetupReminderMinutes) {
    if (!current) return;
    void action.run(async (isCurrent) => {
      if (await turnPushOn(current, { meetupReminderMinutes: minutes }) && isCurrent()) {
        setNotice("Meetup reminder timing saved.");
        device.reload();
      }
    }, "We couldn’t save your Meetup reminder timing. Try again.");
  }

  const enabled = current && (current.checkInTimes !== null || Object.values(current.categories).some(Boolean));

  return <section className="panel form-stack" aria-labelledby="notification-device-heading" aria-busy={busy || undefined}>
    <div className="notification-pair">
      <PanelHeading icon="phone"><h2 id="notification-device-heading">This Device</h2></PanelHeading>
      <div className="notification-status">
        {busy && !current ? <Spinner label="Preparing device notifications" /> : reason ? <Chip>{reason === "blocked" ? "Blocked" : "Unavailable"}</Chip>
          : current && <Chip tone={enabled ? "success" : undefined}>{enabled ? "On" : "Off"}</Chip>}
      </div>
    </div>
    {reason && <div className="notification-inset stack-tight">
      <h3>{guidance[reason][0]}</h3><p className="hint">{guidance[reason][1]}</p>
      {reason === "blocked" && <div><Button type="button" variant="secondary" pending={device.reloading} onClick={device.reload}>Check again</Button></div>}
    </div>}
    {current && !reason && <>
      {options.map(({ key, label, hint }) => <div className="stack-tight" key={key}>
        <label className="check check-row notification-check">
          <input type="checkbox" role="switch" checked={current.categories[key]} disabled={busy}
            onChange={() => change(key, label)} aria-describedby={`notification-${key}-hint`} />
          <span>{label}</span>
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
      <p className="hint">{enabled ? "Alerts stop when you sign out on this device." : Notification.permission === "default"
        ? "Your browser will ask for permission when you turn alerts on." : "Alerts are off on this device."} Muted conversations stay quiet.</p>
      {(hasCheckIns || current.checkInTimes) && <DeviceCheckIns key={JSON.stringify(current.checkInTimes)} initial={current.checkInTimes}
        busy={busy} pending={checkInAction.pending} save={saveCheckIns} />}
      {checkInAction.status.message && <InlineError>{checkInAction.status.message}</InlineError>}
      {current.on && <DeviceTiming key={current.subscription.endpoint} endpoint={current.subscription.endpoint} initial={current.timing}
        action={timingAction} busy={busy} reload={device.reload} />}
    </>}
    {device.state.status === "error" && <InlineError>We couldn’t check alerts on this device. <Button variant="quiet" onClick={device.reload}>Try again</Button></InlineError>}
    {action.status.message && <InlineError>{action.status.message}</InlineError>}
  </section>;
}
