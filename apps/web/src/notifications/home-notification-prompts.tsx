import { useEffect, useState, useSyncExternalStore } from "react";
import { notificationPromptSchema } from "@folkstead/contracts/notifications";
import { Button, Notice } from "@folkstead/ui/controls";
import { AccountSettingsLink, api, communityPath } from "#platform/web";
import { browserPushAvailability } from "./browser-push";
import { dismissInstallPrompt, installPromptMode, promptToInstall, subscribeToInstallPrompt } from "./install-prompt";

export function HomeNotificationPrompts({ communityId, restoreFocus, onInitialCheck }: {
  communityId: string;
  restoreFocus: () => void;
  onInitialCheck: () => void;
}) {
  const [show, setShow] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installError, setInstallError] = useState(false);
  const install = useSyncExternalStore(subscribeToInstallPrompt, installPromptMode);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let checking = false;
    let nextCheck = 0;
    let claimed = false;
    let initialChecked = false;
    async function check() {
      if (signal.aborted || claimed || Date.now() < nextCheck || document.hidden || browserPushAvailability() !== "available") return;
      checking = true;
      try {
        const result = await api(`${communityPath(communityId)}/notifications/prompt`, notificationPromptSchema, { method: "POST", signal });
        if (signal.aborted) return;
        claimed = result.show;
        nextCheck = Date.now() + 60 * 60 * 1_000;
        if (claimed) setShow(true);
      } catch {
        nextCheck = Date.now() + 60 * 1_000;
      } finally {
        checking = false;
      }
    }
    // Strict Mode replaces the effect before a claim can go out.
    const refresh = () => {
      if (checking) return;
      void check().finally(() => {
        if (!signal.aborted && !initialChecked) {
          initialChecked = true;
          onInitialCheck();
        }
      });
    };
    const initial = browserPushAvailability() === "available" ? window.setTimeout(refresh, 0) : undefined;
    if (initial === undefined) {
      initialChecked = true;
      onInitialCheck();
    }
    const interval = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh, { signal });
    document.addEventListener("visibilitychange", refresh, { signal });
    return () => {
      controller.abort();
      window.clearTimeout(initial);
      window.clearInterval(interval);
    };
  }, [communityId, onInitialCheck]);

  function installApp() {
    setInstalling(true);
    void promptToInstall().catch(() => setInstallError(true)).finally(() => {
      setInstalling(false);
      restoreFocus();
    });
  }

  if (show) return <Notice label="Notifications" role="group" aria-label="Turn on notifications" className="stack-tight">
    <p>Turn on notifications to keep up with this community when Folkstead is closed.</p>
    <div className="row">
      <Button asChild variant="secondary"><AccountSettingsLink to="/account/notifications">Choose notifications</AccountSettingsLink></Button>
      <Button variant="quiet" onClick={() => { setShow(false); restoreFocus(); }}>Not now</Button>
    </div>
  </Notice>;

  if (!install && !installing && !installError) return null;
  return <Notice label="Folkstead app" role="group" aria-label="Install Folkstead" className="stack-tight">
    {install === "ios" ? <p>To install Folkstead, open this page in Safari. Tap Share, then Add to Home Screen. If you see Open as Web App, leave it on. Open Folkstead from its new icon.</p>
      : installError ? <p role="status">We couldn’t open the install prompt. Use your browser’s menu to install Folkstead.</p>
      : <p>Install Folkstead to open it directly from your device.</p>}
    <div className="row">
      {(install === "browser" || installing) && <Button variant="secondary" pending={installing} onClick={installApp}>Install Folkstead</Button>}
      <Button variant="quiet" disabled={installing} onClick={() => { dismissInstallPrompt(); setInstallError(false); restoreFocus(); }}>Not now</Button>
    </div>
  </Notice>;
}
