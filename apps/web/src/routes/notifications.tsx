import { Link } from "@tanstack/react-router";
import { useContext, useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Button, InlineError, PageHeader, SectionHeading, Spinner } from "@folkstead/ui/controls";
import { notificationSettingsSchema } from "@folkstead/contracts/notifications";
import type { NotificationCommunity } from "@folkstead/contracts/notifications";
import { chatSoundsEnabled, chatSoundsKey, previewChatSound, setChatSoundsEnabled } from "#chat/web/shell";
import { api, NoticeContext, useLoad } from "#platform/web";
import { CommunityNotifications } from "../notifications/community-notifications";
import { DeviceNotifications, useNotificationDevice } from "../notifications/device-notifications";
import type { NotificationEditing } from "../notifications/device-notifications";

export function NotificationsPage() {
  return <div className="account-page notification-page wrap-anywhere">
    <PageHeader plain title="Notifications" back={{ label: "Your Communities", link: <Link to="/communities" /> }} />
    <NotificationSettings />
  </div>;
}

/** Within setup, show device settings and only the current community's choices. */
export function NotificationSettings({ setup }: { setup?: {
  communityId: string | undefined;
  actions: (state: NotificationEditing) => ReactNode;
} }) {
  const settings = useLoad((signal) => api("/api/notifications", notificationSettingsSchema, { signal }), { key: "account-notifications" });
  return <div className="stack">
    {settings.data && <AlertSettings communities={setup
      ? settings.data.communities.filter(({ id }) => id === setup.communityId)
      : settings.data.communities} mode={settings.data.deviceAlerts} setupActions={setup?.actions} />}
    {settings.state.status === "loading" && <div className="panel notification-loading"><Spinner label="Loading notification settings" /></div>}
    {settings.state.status === "error" && <div className="panel form-stack">
      <InlineError>We couldn’t load your notification settings.</InlineError>
      <div><Button variant="secondary" pending={settings.reloading} onClick={settings.reload}>Try again</Button></div>
    </div>}
    {!settings.data && setup?.actions({ pending: false, dirty: false, blocked: true })}
    {!setup && <ChatSounds />}
  </div>;
}

function AlertSettings({ communities, mode, setupActions }: {
  communities: NotificationCommunity[];
  mode: "available" | "hosted-demo" | "unavailable";
  setupActions: ((state: NotificationEditing) => ReactNode) | undefined;
}) {
  const [expanded, setExpanded] = useState(!!setupActions);
  const [deviceEditing, setDeviceEditing] = useState<NotificationEditing>({ pending: false, dirty: false, blocked: true });
  const [communityEditing, setCommunityEditing] = useState<NotificationEditing>({ pending: false, dirty: false, blocked: false });
  const disclosure = useRef<HTMLButtonElement>(null);
  const info = useNotificationDevice(mode);

  function reviewDevice() {
    setExpanded(true);
    disclosure.current?.focus();
  }

  return <>
    <DeviceNotifications info={info} expanded={expanded} setExpanded={setExpanded} disclosure={disclosure}
      hasCheckIns={communities.some(({ dailyCheckIns }) => dailyCheckIns)} onEditing={setupActions ? setDeviceEditing : undefined} />
    {(!setupActions || communities.length > 0) && <CommunityNotifications communities={communities} delivery={info.delivery}
      reviewDevice={reviewDevice} onEditing={setupActions ? setCommunityEditing : undefined} />}
    {setupActions?.({
      pending: deviceEditing.pending || communityEditing.pending,
      dirty: deviceEditing.dirty,
      blocked: deviceEditing.blocked || communityEditing.blocked,
    })}
  </>;
}

/** Chat sound plays locally while the app is open and is saved immediately on this browser. */
function ChatSounds() {
  const setNotice = useContext(NoticeContext);
  const [on, setOn] = useState(chatSoundsEnabled);
  const [saveError, setSaveError] = useState(false);
  const [playError, setPlayError] = useState(false);
  const [playing, setPlaying] = useState(false);
  const hintId = useId();
  const saveErrorId = useId();

  // Another tab of this device may change the switch.
  useEffect(() => {
    const follow = (event: StorageEvent) => {
      if (event.key === chatSoundsKey || event.key === null) setOn(chatSoundsEnabled());
    };
    window.addEventListener("storage", follow);
    return () => window.removeEventListener("storage", follow);
  }, []);

  function choose(next: boolean) {
    setPlayError(false);
    try {
      setChatSoundsEnabled(next);
    } catch {
      setSaveError(true);
      return;
    }
    setSaveError(false);
    setOn(next);
    setNotice(next ? "Chat sounds turned on." : "Chat sounds turned off.");
  }

  function play() {
    setPlayError(false);
    setPlaying(true);
    previewChatSound().catch(() => setPlayError(true)).finally(() => setPlaying(false));
  }

  return (
    <section className="stack-tight" aria-labelledby="chat-sounds-heading">
      <SectionHeading><h2 id="chat-sounds-heading">Chat Sounds</h2></SectionHeading>
      <div className="panel notification-expanded stack-tight">
        <label className="check check-row notification-check">
          <span>Play sounds on this device</span>
          <input type="checkbox" role="switch" checked={on} onChange={(event) => choose(event.currentTarget.checked)}
            aria-describedby={saveError ? `${hintId} ${saveErrorId}` : hintId} />
        </label>
        <p id={hintId} className="hint">While Folkstead is open, unmuted conversations can play a short tone. This works separately from notifications.</p>
        {saveError && <InlineError id={saveErrorId}>We couldn’t save this setting on this device. Try again.</InlineError>}
        <div><Button type="button" variant="secondary" pending={playing} onClick={play}>Play sound</Button></div>
        {playError && <InlineError>We couldn’t play the sound. Check this device’s sound settings.</InlineError>}
      </div>
    </section>
  );
}
