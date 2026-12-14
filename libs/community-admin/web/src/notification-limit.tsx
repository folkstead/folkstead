import { useContext } from "react";
import { notificationDetails, notificationLimitSchema } from "@folkstead/contracts/notifications";
import type { NotificationDetail } from "@folkstead/contracts/notifications";
import { Button, InlineError, Spinner } from "@folkstead/ui/controls";
import { PanelHeading } from "@folkstead/ui/icons";
import { api, communityPath, jsonPost, NoticeContext, NotificationSample, notificationDetailDescriptions, notificationDetailLabels, useAction, useLoad } from "#platform/web";

export function NotificationLimit({ communityId, name }: { communityId: string; name: string }) {
  const path = communityPath(communityId) + "/notifications/limit";
  const settings = useLoad((signal) => api(path, notificationLimitSchema, { signal }), { key: communityId });
  const setNotice = useContext(NoticeContext);
  const action = useAction();
  const busy = settings.state.status === "loading" || settings.reloading || action.pending;

  function save(limit: NotificationDetail) {
    void action.run(async (isCurrent) => {
      await api(path, notificationLimitSchema, { ...jsonPost({ limit }), method: "PUT" });
      if (isCurrent()) {
        settings.reload();
        setNotice("Notification detail saved.");
      }
    }, "We couldn’t save the notification detail. Try again.");
  }

  return <section className="panel form-stack" aria-labelledby="notification-limit" aria-busy={busy || undefined}>
    <div className="notification-pair"><PanelHeading icon="shield"><h2 id="notification-limit">Notification Detail</h2></PanelHeading>
      <div className="notification-status">{busy && <Spinner label="Updating notification detail" />}</div>
    </div>
    <p className="hint">Choose the most detail alerts from {name} can show. Members can choose less on all their devices.</p>
    {settings.data && <>
      <fieldset className="theme-field" disabled={busy}>
        <legend>Maximum detail</legend>
        {notificationDetails.map((detail) => <label key={detail} className="check check-row notification-check">
          <input type="radio" name="maximum-notification-detail" value={detail} checked={detail === settings.data?.limit} onChange={() => save(detail)} />
          <span>{notificationDetailLabels[detail]}<span className="hint notification-limit-description">{notificationDetailDescriptions[detail]}</span></span>
        </label>)}
      </fieldset>
      <NotificationSample name={name} detail={settings.data.limit} />
    </>}
    {settings.state.status === "error" && <InlineError>We couldn’t load the notification detail. <Button variant="quiet" onClick={settings.reload}>Try again</Button></InlineError>}
    {action.status.message && <InlineError>{action.status.message}</InlineError>}
  </section>;
}
