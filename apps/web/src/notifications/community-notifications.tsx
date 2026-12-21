import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { effectiveNotificationDetail, notificationDetails, notificationPreferencesSchema } from "@folkstead/contracts/notifications";
import type { NotificationCommunity, NotificationPreferencesUpdate } from "@folkstead/contracts/notifications";
import { Button, ChevronIcon, Chip, InlineError, Notice, SectionHeading, Spinner } from "@folkstead/ui/controls";
import { accessDenied, api, ApiError, CommunityMark, communityPath, jsonPost, NoticeContext, NotificationSample, notificationDetailDescriptions, notificationDetailLabels, useAction } from "#platform/web";
import type { DeviceDelivery, NotificationEditing } from "./device-notifications";

const feeds = [
  { key: "chatMuted", category: "communityChat", label: "Community Chat", switchLabel: "Community Chat alerts" },
  { key: "announcementsMuted", category: "announcements", label: "Announcements", switchLabel: "Announcement alerts" },
] as const;

type PreferenceFeedback =
  | { kind: "save"; message: string; change: NotificationPreferencesUpdate }
  | { kind: "refresh" | "limit"; message: string };

export function CommunityNotifications({ communities, delivery, reviewDevice, onEditing }: {
  communities: NotificationCommunity[];
  delivery: DeviceDelivery;
  reviewDevice: () => void;
  onEditing?: ((state: NotificationEditing) => void) | undefined;
}) {
  const [removed, setRemoved] = useState<readonly string[]>([]);
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (removed.length) feedback.current?.focus();
  }, [removed]);
  const visible = communities.filter(({ id }) => !removed.includes(id));

  return <section className="stack-tight" aria-labelledby="notification-communities-heading">
    <div className="notification-pair">
      <SectionHeading><h2 id="notification-communities-heading">Your Communities</h2></SectionHeading>
      <span className="meta text-primary">All devices</span>
    </div>
    <p className="hint">Each row shows allowed alerts and lock-screen detail. Device settings can still silence alerts.</p>
    {removed.length > 0 && <div ref={feedback} tabIndex={-1}>
      <InlineError>You no longer have access to a community. Its settings have been removed.</InlineError>
    </div>}
    {visible.length ? <ul className="panel notification-communities">
      {visible.map((community) => <CommunityPreferences key={community.id} initial={community} delivery={delivery}
        reviewDevice={reviewDevice} onEditing={onEditing} onDenied={() => {
          setRemoved((previous) => [...previous, community.id]);
          onEditing?.({ pending: false, dirty: false, blocked: true });
        }} />)}
    </ul> : <p className="hint">No communities yet.</p>}
  </section>;
}

function CommunityPreferences({ initial, delivery, reviewDevice, onDenied, onEditing }: {
  initial: NotificationCommunity;
  delivery: DeviceDelivery;
  reviewDevice: () => void;
  onDenied: () => void;
  onEditing: ((state: NotificationEditing) => void) | undefined;
}) {
  const [selection, setSelection] = useState(initial);
  const [expanded, setExpanded] = useState(false);
  const [feedback, setFeedback] = useState<PreferenceFeedback>();
  const [refreshNeeded, setRefreshNeeded] = useState(false);
  const id = useId();
  const setNotice = useContext(NoticeContext);
  const action = useAction();
  const header = useRef<HTMLButtonElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const { muted, name, limit } = selection;
  const detail = effectiveNotificationDetail(selection.detail, limit);
  const path = communityPath(initial.id) + "/notifications/preferences";
  const summary = muted ? "Muted" : selection.chatMuted && selection.announcementsMuted ? "Both feeds off"
    : selection.chatMuted ? "Chat off" : selection.announcementsMuted ? "Announcements off" : "Alerts on";
  const disabled = action.pending || refreshNeeded;
  const blocked = refreshNeeded || feedback !== undefined;
  useLayoutEffect(() => {
    onEditing?.({ pending: action.pending, dirty: false, blocked });
  }, [onEditing, action.pending, blocked]);

  function returnRetryFocus() {
    if (document.activeElement === retryButton.current) header.current?.focus();
  }

  async function refreshLimit(isCurrent: () => boolean) {
    try {
      const updated = await api(path, notificationPreferencesSchema);
      if (!isCurrent()) return;
      setSelection({ ...initial, ...updated });
      setRefreshNeeded(false);
      returnRetryFocus();
      setFeedback({ kind: "limit", message: `The owner now limits alerts to ${notificationDetailLabels[updated.limit]}. Your change wasn’t saved.` });
    } catch (error) {
      if (!isCurrent()) return;
      if (accessDenied(error)) onDenied();
      else setFeedback({ kind: "refresh", message: "The owner changed what alerts can show. Your detail change wasn’t saved. Check the new limit before editing." });
    }
  }

  function save(change: NotificationPreferencesUpdate, retrying = false) {
    void action.run(async (isCurrent) => {
      if (!retrying) setFeedback(undefined);
      try {
        const saved = await api(path, notificationPreferencesSchema, { ...jsonPost(change), method: "PUT" });
        if (!isCurrent()) return;
        setSelection({ ...initial, ...saved });
        returnRetryFocus();
        setFeedback(undefined);
        setNotice(change.detail === undefined ? `${name} alerts updated.` : "Lock-screen detail saved.");
      } catch (error) {
        if (!isCurrent()) return;
        if (accessDenied(error)) onDenied();
        else if (error instanceof ApiError && error.code === "NOTIFICATION_DETAIL_LIMIT") {
          setRefreshNeeded(true);
          await refreshLimit(isCurrent);
        } else setFeedback({ kind: "save", message: "We couldn’t save your notification settings.", change });
      }
    });
  }

  function retry() {
    if (action.pending || !feedback) return;
    if (feedback.kind === "refresh") void action.run(refreshLimit);
    else if (feedback.kind === "save") save(feedback.change, true);
  }

  function dismiss() {
    if (action.pending) return;
    setFeedback(undefined);
    header.current?.focus();
  }

  const conflicts = delivery.categories && delivery.status === "On" && !muted
    ? feeds.filter(({ key, category }) => !selection[key] && !delivery.categories?.[category]) : [];
  const deliveryNote = conflicts.length === 2 ? "Community Chat and Announcements are off on this device."
    : conflicts[0] ? `${conflicts[0].label} ${conflicts[0].category === "announcements" ? "are" : "is"} off on this device.` : "";

  return <li className="notification-community">
    <h3>
      <button ref={header} className="notification-disclosure" type="button" aria-expanded={expanded} aria-controls={id}
        aria-label={name} aria-describedby={`${id}-summary`} onClick={() => setExpanded(!expanded)}>
        <span className="notification-mark" data-theme={initial.theme}><CommunityMark name={name} /></span>
        <span className="notification-disclosure-text"><span>{name}</span>
          <span className="meta notification-summary" id={`${id}-summary`}>{summary}
            <span className="sr-only">. Lock screen: {refreshNeeded ? "Review needed" : notificationDetailLabels[detail]}.</span>
            {feedback && <span className="notification-review">Review needed</span>}
          </span>
        </span>
        {!refreshNeeded && <Chip aria-hidden="true" tone={detail === "private" ? "accent" : undefined}>{notificationDetailLabels[detail]}</Chip>}
        <span className="notification-disclosure-icon">
          {action.pending ? <Spinner label="Saving notification settings" /> : <ChevronIcon />}
        </span>
      </button>
    </h3>
    <p className="sr-only" role="status" aria-atomic="true">{feedback && !action.pending ? `${name}. ${feedback.message}` : ""}</p>
    <div className="notification-expanded stack" id={id} hidden={!expanded} aria-busy={action.pending || undefined}>
      {feedback && <Notice tone="danger" className="stack-tight">
        <p>{feedback.message}</p>
        <div className="row">
          {feedback.kind !== "limit" && <Button ref={retryButton} type="button" variant="secondary"
            pending={action.pending} aria-disabled={action.pending} onClick={retry}>Try again</Button>}
          {feedback.kind !== "refresh" && <Button type="button" variant="quiet" aria-disabled={action.pending}
            onClick={dismiss}>{feedback.kind === "limit" ? "Got it" : "Dismiss"}</Button>}
        </div>
      </Notice>}
      <div className="stack-tight">
        <label className="check check-row notification-check">
          <span>Community alerts</span>
          <input type="checkbox" role="switch" checked={!muted} disabled={disabled} aria-describedby={`${id}-scope`}
            onChange={(event) => save({ muted: !event.currentTarget.checked })} />
        </label>
        <p className="hint" id={`${id}-scope`}>Applies to all your devices.</p>
        <div className="notification-feed-options">
          {feeds.map(({ key, switchLabel }) => <label key={key} className="check check-row notification-check">
            <span>{switchLabel}</span>
            <input type="checkbox" role="switch" checked={!selection[key]} disabled={disabled || muted}
              onChange={(event) => save({ [key]: !event.currentTarget.checked })} />
          </label>)}
        </div>
      </div>
      {muted && <p className="notification-inset hint"><strong>Muted on all devices</strong><br />
        Your feed choices and lock-screen detail stay saved until you turn alerts back on.</p>}
      <div className="notification-inset stack-tight">
        <p className="hint">{delivery.count} {delivery.message} {deliveryNote}</p>
        <div><Button type="button" variant="quiet" onClick={reviewDevice}>Review this device <ChevronIcon /></Button></div>
      </div>
      {!refreshNeeded && <>
        <fieldset className="notification-lock-screen stack-tight">
          <legend>Lock Screen</legend>
          {limit !== "full" && <p className="hint">The owner limits detail to {notificationDetailLabels[limit]}.
            {detail !== selection.detail && ` Your saved choice is ${notificationDetailLabels[selection.detail]}.`}
          </p>}
          <div className="notification-detail-options" role="group" aria-label="Lock-screen detail">
            {notificationDetails.map((option) => <Button key={option} type="button" variant="secondary"
              aria-pressed={detail === option} disabled={disabled || muted || effectiveNotificationDetail(option, limit) !== option}
              onClick={() => { if (selection.detail !== option) save({ detail: option }); }}>{notificationDetailLabels[option]}</Button>)}
          </div>
          <p className="hint">{notificationDetailDescriptions[detail]}</p>
        </fieldset>
        <div aria-live={expanded ? "polite" : "off"}><NotificationSample name={name} detail={detail} whenUnmuted={muted} /></div>
      </>}
    </div>
  </li>;
}
