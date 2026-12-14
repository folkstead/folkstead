import { useContext, useEffect, useId, useState } from "react";
import { Button, InlineError, PageHeader } from "@folkstead/ui/controls";
import { PanelHeading } from "@folkstead/ui/icons";
import { chatSoundsEnabled, chatSoundsKey, previewChatSound, setChatSoundsEnabled } from "#chat/web/shell";
import { NoticeContext } from "#platform/web";

const options = [{ value: true, label: "On" }, { value: false, label: "Off" }] as const;

/** What this device does when something arrives. Saved on the device at once, so there is no Save button. */
export function NotificationsPage() {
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
    <div className="account-page">
      <PageHeader title="Notifications">Choose what this device does when a message arrives.</PageHeader>
      <form className="panel form-stack notification-settings" aria-labelledby="chat-sounds-heading" onSubmit={(event) => event.preventDefault()}>
        <PanelHeading icon="chat"><h2 id="chat-sounds-heading">Chat Sounds</h2></PanelHeading>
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
    </div>
  );
}
