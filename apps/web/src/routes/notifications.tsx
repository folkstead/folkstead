import { Link } from "@tanstack/react-router";
import { useContext, useEffect, useId, useState } from "react";
import { Button, InlineError, PageHeader, SectionHeading, Spinner } from "@folkstead/ui/controls";
import { notificationSettingsSchema } from "@folkstead/contracts/notifications";
import { chatSoundsEnabled, chatSoundsKey, previewChatSound, setChatSoundsEnabled } from "#chat/web/shell";
import { api, NoticeContext, useLoad } from "#platform/web";
import { CommunityNotifications } from "../notifications/community-notifications";
import { DeviceNotifications } from "../notifications/device-notifications";

const options = [{ value: true, label: "On" }, { value: false, label: "Off" }] as const;

export function NotificationsPage() {
  const settings = useLoad((signal) => api("/api/notifications", notificationSettingsSchema, { signal }), { key: "account-notifications" });
  return <div className="account-page notification-page wrap-anywhere">
    <PageHeader plain title="Notifications" back={{ label: "Your Communities", link: <Link to="/communities" /> }}>Choose which alerts reach this device and what they show.</PageHeader>
    <div className="stack">
      {settings.data && <>
        <DeviceNotifications mode={settings.data.deviceAlerts} hasCheckIns={settings.data.communities.some(({ dailyCheckIns }) => dailyCheckIns)} />
        <CommunityNotifications communities={settings.data.communities} />
      </>}
      {settings.state.status === "loading" && <div className="panel notification-loading"><Spinner label="Loading notification settings" /></div>}
      {settings.state.status === "error" && <div className="panel form-stack">
        <InlineError>We couldn’t load your notification settings.</InlineError>
        <div><Button variant="secondary" pending={settings.reloading} onClick={settings.reload}>Try again</Button></div>
      </div>}
      <ChatSounds />
    </div>
  </div>;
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
    <form className="form-stack notification-settings border-t border-border pt-4" aria-labelledby="chat-sounds-heading" onSubmit={(event) => event.preventDefault()}>
      <SectionHeading><h2 id="chat-sounds-heading">Chat Sounds</h2></SectionHeading>
      <fieldset className="theme-field" aria-describedby={saveError ? `${hintId} ${saveErrorId}` : hintId}>
        <legend>Chat sounds</legend>
        <div className="field">
          <div className="stack-tight">
            {options.map((option) => <label key={option.label} className="check check-row">
              <input type="radio" name="chatSounds" value={option.label.toLowerCase()} checked={on === option.value} onChange={() => choose(option.value)} />
              <span>{option.label}</span>
            </label>)}
          </div>
          <p id={hintId} className="hint">Plays a short tone when someone else’s message arrives while Folkstead is open on this device, after you’ve tapped or clicked the page. One open tab plays it. Muted conversations stay quiet.</p>
          {saveError && <InlineError id={saveErrorId}>We couldn’t save this setting on this device. Try again.</InlineError>}
        </div>
      </fieldset>
      <div className="row"><Button type="button" variant="secondary" pending={playing} onClick={play}>Play sound</Button></div>
      {playError && <InlineError>We couldn’t play the sound. Check this device’s sound settings.</InlineError>}
    </form>
  );
}
