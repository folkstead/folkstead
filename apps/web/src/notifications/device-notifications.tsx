import type { NotificationCategories } from "@folkstead/contracts/notifications";
import { useContext } from "react";
import { Button, Chip, InlineError, Spinner } from "@folkstead/ui/controls";
import { PanelHeading } from "@folkstead/ui/icons";
import { NoticeContext, useAction, useLoad } from "#platform/web";
import { loadBrowserPush, turnPushOff, turnPushOn } from "./browser-push";
import { DeviceTiming } from "./device-timing";

const guidance = {
  blocked: ["Notifications are blocked", "Allow notifications for Folkstead in your browser or device settings, then check again."],
  ios: ["Open Folkstead from your Home Screen", "On your iPhone or iPad, open Folkstead in Safari, tap Share, then Add to Home Screen. Open the new icon and sign in to turn on notifications."],
  android: ["Notifications aren’t available in the Android app yet.", "Open Folkstead in a supported browser to get alerts on this device."],
  unsupported: ["This browser can’t receive notifications.", "Open Folkstead in a browser that supports notifications."],
  "hosted-demo": ["Notifications are off in the hosted demo.", "This demo can’t send alerts to your device."],
  unavailable: ["Notifications are unavailable.", "Device alerts are turned off for this Folkstead site."],
} as const;

export function DeviceNotifications({ mode }: { mode: "available" | "hosted-demo" | "unavailable" }) {
  const setNotice = useContext(NoticeContext);
  const device = useLoad(loadBrowserPush, { key: "browser-push", enabled: mode === "available", refreshOnFocus: true });
  const action = useAction();
  const timingAction = useAction();
  const current = device.data?.availability === "available" ? device.data : undefined;
  const reason = mode !== "available" ? mode : device.data?.availability !== "available" ? device.data?.availability : undefined;
  const busy = action.pending || timingAction.pending || device.reloading || device.state.status === "loading";

  function change(category: keyof NotificationCategories) {
    if (!current) return;
    const enabled = !current.categories[category];
    const categories = { ...current.categories, [category]: enabled };
    const label = category === "directMessages" ? "Direct message" : "Quick invite";
    void action.run(async (isCurrent) => {
      let saved = true;
      if (categories.directMessages || categories.quickInvites) saved = await turnPushOn(current, categories);
      else await turnPushOff(current);
      if (!isCurrent()) return;
      if (saved) setNotice(label + (enabled ? " alerts turned on on this device." : " alerts turned off on this device."));
      device.reload();
    }, "We couldn’t change alerts on this device. Try again.");
  }
  const enabled = current?.categories.directMessages || current?.categories.quickInvites;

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
      <label className="check check-row notification-check">
        <input type="checkbox" role="switch" checked={current.categories.directMessages} disabled={busy} onChange={() => change("directMessages")} aria-describedby="direct-alert-hint" />
        <span>Direct messages</span>
      </label>
      <p id="direct-alert-hint" className="hint">Get an alert when someone messages you and you’re away from that conversation.</p>
      <label className="check check-row notification-check">
        <input type="checkbox" role="switch" checked={current.categories.quickInvites} disabled={busy}
          onChange={() => change("quickInvites")} aria-describedby="quick-invite-alert-hint" />
        <span>Quick invites</span>
      </label>
      <p id="quick-invite-alert-hint" className="hint">Get alerts for new invites, responses to your invites, and changes to invites you’re interested in.</p>
      <p className="hint">{enabled ? "Alerts stop when you sign out on this device." : Notification.permission === "default"
        ? "Your browser will ask for permission when you turn alerts on." : "Alerts are off on this device."} Muted conversations stay quiet.</p>
      {current.on && <DeviceTiming key={current.subscription.endpoint} endpoint={current.subscription.endpoint} initial={current.timing}
        action={timingAction} busy={busy} reload={device.reload} />}
    </>}
    {device.state.status === "error" && <InlineError>We couldn’t check alerts on this device. <Button variant="quiet" onClick={device.reload}>Try again</Button></InlineError>}
    {action.status.message && <InlineError>{action.status.message}</InlineError>}
  </section>;
}
