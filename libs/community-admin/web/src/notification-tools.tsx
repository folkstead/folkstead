import { useRouter } from "@tanstack/react-router";
import { useContext, useState } from "react";
import { notificationReachabilitySchema, notificationTestResultSchema } from "@folkstead/contracts/notifications";
import { Button, InlineError, Select, Spinner } from "@folkstead/ui/controls";
import { PanelHeading } from "@folkstead/ui/icons";
import { accessDenied, api, communityPath, jsonPost, NoticeContext, useAction, useLoad } from "#platform/web";

export function NotificationTools({ communityId }: { communityId: string }) {
  const path = `${communityPath(communityId)}/notifications`;
  const router = useRouter();
  const setNotice = useContext(NoticeContext);
  const [memberId, setMemberId] = useState("");
  const reachability = useLoad((signal) => api(path + "/reachability", notificationReachabilitySchema, { signal, cache: "no-store" }), {
    key: communityId, refreshOnFocus: true,
    onError: async (error) => { if (accessDenied(error)) await router.invalidate(); },
  });
  const action = useAction();
  const data = reachability.state.status === "ready" ? reachability.state.data : undefined;
  const selected = data?.members.find(({ id }) => id === memberId);

  function sendTest() {
    if (!selected) return;
    void action.run(async (isCurrent) => {
      try {
        const { status } = await api(path + "/test", notificationTestResultSchema, jsonPost({ memberId: selected.id }));
        if (!isCurrent()) return;
        if (status === "queued") setNotice("Test notification queued.");
        else if (status === "recent") action.setStatus({ message: "A test was already queued for this member in the past hour.", fields: {} });
        else {
          action.setStatus({ message: "This member can’t receive a test right now.", fields: {} });
          reachability.reload();
        }
      } catch (error) {
        if (isCurrent() && accessDenied(error)) reachability.reload();
        throw error;
      }
    }, "We couldn’t queue the test notification. Try again.");
  }

  const busy = action.pending || reachability.reloading;
  return <section className="panel form-stack" aria-labelledby="notification-tools-heading" aria-busy={busy}>
    <PanelHeading icon="phone"><h2 id="notification-tools-heading">Notification Tools</h2></PanelHeading>
    {reachability.state.status === "loading" && <Spinner label="Checking notification reachability" />}
    {reachability.state.status === "error" && <div className="stack-tight">
      <InlineError>We couldn’t check which members can receive notifications.</InlineError>
      <div><Button variant="secondary" pending={reachability.reloading} onClick={reachability.reload}>Try again</Button></div>
    </div>}
    {data && (data.availability === "unavailable" || data.availability === "hosted-demo" ? <p className="hint">Device notifications are unavailable on this site.</p>
      : data.members.length === 0 ? <p>No members can receive notifications from this community right now.</p>
      : data.availability === "synthetic" ? <>
        <p className="hint">Tests are simulated and limited to one per member per hour.</p>
        <label className="field">
          <span>Members who can receive notifications</span>
          <Select value={selected?.id ?? ""} disabled={busy} onChange={(event) => {
            setMemberId(event.target.value);
            action.setStatus({ message: "", fields: {} });
          }}>
            <option value="">Choose a member</option>
            {data.members.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </Select>
        </label>
        <div><Button disabled={!selected || reachability.reloading} pending={action.pending} onClick={sendTest}>Send test notification</Button></div>
      </> : <div className="stack-tight">
        <h3>Members who can receive notifications</h3>
        <ul className="item-rows">{data.members.map(({ id, name }) => <li key={id}>{name}</li>)}</ul>
      </div>)}
    <InlineError>{action.status.message}</InlineError>
  </section>;
}
