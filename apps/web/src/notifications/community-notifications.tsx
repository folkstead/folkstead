import { useContext, useId, useState } from "react";
import { effectiveNotificationDetail, notificationDetails, notificationDetailSchema, notificationPreferencesSchema } from "@folkstead/contracts/notifications";
import type { NotificationCommunity, NotificationPreferencesUpdate } from "@folkstead/contracts/notifications";
import { Field, InlineError, Spinner } from "@folkstead/ui/controls";
import { PanelHeading } from "@folkstead/ui/icons";
import { api, ApiError, CommunityMark, communityPath, jsonPost, NoticeContext, NotificationSample, notificationDetailDescriptions, notificationDetailLabels, useAction } from "#platform/web";

const feedMutes = [
  { key: "chatMuted", label: "Community Chat" },
  { key: "announcementsMuted", label: "Announcements" },
] as const;

export function CommunityNotifications({ communities }: { communities: NotificationCommunity[] }) {
  return <section className="panel form-stack" aria-labelledby="notification-communities-heading">
    <PanelHeading icon="users"><h2 id="notification-communities-heading">Your Communities</h2></PanelHeading>
    <p className="hint">Mute a community or choose what appears on your lock screen. These settings apply to all your devices, even if alerts are off here.</p>
    {communities.length ? <ul className="notification-communities">
      {communities.map((community) => <CommunityPreferences key={community.id} initial={community} />)}
    </ul> : <p className="hint">No communities yet.</p>}
  </section>;
}

function CommunityPreferences({ initial }: { initial: NotificationCommunity }) {
  const [selection, setSelection] = useState(initial);
  const id = useId();
  const setNotice = useContext(NoticeContext);
  const action = useAction();
  const { muted, name, limit } = selection;
  const detail = effectiveNotificationDetail(selection.detail, limit);
  const path = communityPath(initial.id) + "/notifications/preferences";

  function save(change: NotificationPreferencesUpdate, notice: string) {
    void action.run(async (isCurrent) => {
      try {
        const saved = await api(path, notificationPreferencesSchema, { ...jsonPost(change), method: "PUT" });
        if (!isCurrent()) return;
        setSelection({ ...initial, ...saved });
        setNotice(notice);
      } catch (error) {
        if (error instanceof ApiError && error.code === "NOTIFICATION_DETAIL_LIMIT") {
          const updated = await api(path, notificationPreferencesSchema);
          if (isCurrent()) setSelection({ ...initial, ...updated });
        }
        throw error;
      }
    }, "We couldn’t save your notification settings. Try again.");
  }

  return <li className="notification-community stack-tight" aria-labelledby={id} aria-busy={action.pending || undefined}>
    <div className="notification-pair">
      <div className="notification-community-name">
        <span data-theme={initial.theme}><CommunityMark name={name} /></span><h3 id={id}>{name}</h3>
      </div>
      <label className="check check-row notification-check">
        <input type="checkbox" role="switch" aria-label={`Mute ${name} on all devices`} checked={muted} disabled={action.pending} onChange={(event) => {
          const checked = event.currentTarget.checked;
          save({ muted: checked }, `${name} ${checked ? "muted" : "unmuted"} on all devices.`);
        }} />
        <span>Mute</span>
      </label>
    </div>
    {muted ? <div className="notification-inset stack-tight">
      <strong>Muted on all devices</strong>
      <p className="hint">Your {notificationDetailLabels[detail]} detail setting applies when you unmute this community.</p>
    </div> : <>
      {feedMutes.map(({ key, label }) => <label key={key} className="check check-row notification-check">
        <input type="checkbox" role="switch" aria-label={`Mute ${label} in ${name}`} checked={selection[key]} disabled={action.pending} onChange={(event) => {
          const checked = event.currentTarget.checked;
          save({ [key]: checked }, `${label} ${checked ? "muted" : "unmuted"} in ${name}.`);
        }} />
        <span>Mute {label}</span>
      </label>)}
      <Field as="select" label="Notification detail" hint={`${limit === "full" ? "" : `The owner limits alerts to ${notificationDetailLabels[limit]}. `}${notificationDetailDescriptions[detail]}`}
        controlProps={{ value: detail, disabled: action.pending, "aria-label": `${name} notification detail`, onChange: (event) => {
          const next = notificationDetailSchema.safeParse(event.currentTarget.value);
          if (next.success) save({ detail: next.data }, "Notification detail saved.");
        }, children: notificationDetails.map((option) => <option key={option} value={option} disabled={effectiveNotificationDetail(option, limit) !== option}>{notificationDetailLabels[option]}</option>) }} />
      <NotificationSample name={name} detail={detail} />
    </>}
    <div className="notification-save-status">{action.pending && <Spinner label="Saving notification settings" />}</div>
    {action.status.message && <InlineError>{action.status.message}</InlineError>}
  </li>;
}
