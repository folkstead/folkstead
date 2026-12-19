import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { adminPermissionsSchema } from "@folkstead/contracts/community";
import type { AdminPermission, AdminPermissions, Community } from "@folkstead/contracts/community";
import { Button, InlineError, Spinner } from "@folkstead/ui/controls";
import { PanelHeading } from "@folkstead/ui/icons";
import { accessDenied, api, ApiError, communityPath, jsonPost, useAction, useLoad } from "#platform/web";

const permissions: ReadonlyArray<{ key: AdminPermission; label: string }> = [
  { key: "announcements", label: "Post announcements" },
  { key: "settings", label: "Edit community settings" },
  { key: "profileFields", label: "Manage profile fields" },
  { key: "activityLog", label: "See the activity log" },
  { key: "removeMembers", label: "Remove members for good" },
  { key: "memberReminders", label: "Send reminders to members" },
  { key: "addMembers", label: "Add members directly" },
];

export function AdminPermissionsPanel({ community, setNotice }: { community: Community; setNotice: (text: string) => void }) {
  const router = useRouter();
  const path = communityPath(community.id) + "/settings/admin-permissions";
  const load = useLoad((signal) => api(path, adminPermissionsSchema, { signal, cache: "no-store" }), {
    key: path, onError: async (error) => { if (accessDenied(error)) await router.invalidate(); },
  });
  const action = useAction();
  const [snapshot, setSnapshot] = useState<{ base: AdminPermissions; saved: AdminPermissions }>();
  const current = snapshot && snapshot.base === load.data ? snapshot.saved : load.data;

  function save(permission: AdminPermission, allowed: boolean) {
    if (!current || !load.data || load.reloading || load.state.status !== "ready") return;
    const base = load.data;
    void action.run(async (isCurrent) => {
      try {
        const saved = await api(path, adminPermissionsSchema, { ...jsonPost({ permission, allowed, expectedAllowed: current[permission] }), method: "PATCH" });
        if (!isCurrent()) return;
        setSnapshot({ base, saved });
        setNotice("Admin permissions saved.");
      } catch (error) {
        if (!isCurrent()) return;
        if (accessDenied(error)) await router.invalidate();
        if (error instanceof ApiError && error.code === "COMMUNITY_SETTINGS_CONFLICT") load.reload();
        throw error;
      }
    }, "We couldn’t save admin permissions. Review the current settings and try again.");
  }

  return <section id="admin-permissions-panel" className="panel form-stack" aria-labelledby="admin-permissions-heading">
    <PanelHeading icon="shield"><h2 id="admin-permissions-heading">Admin Permissions</h2></PanelHeading>
    <p className="hint">These choices apply to every admin in {community.name}. Only you can change them or appoint admins.</p>
    <fieldset className="theme-field admin-permission-options" aria-label="Admin permissions"
      disabled={!current || action.pending || load.reloading || load.state.status !== "ready"}
      aria-busy={action.pending || load.reloading || load.state.status === "loading"}>
      {permissions.map(({ key, label }) => <label className="check check-row" key={key}>
        <input type="checkbox" checked={current?.[key] ?? false} onChange={(event) => save(key, event.target.checked)} />
        <span>{label}</span>
      </label>)}
      {!current && load.state.status === "loading" && <Spinner label="Loading admin permissions" />}
    </fieldset>
    {load.state.status === "error" && <div className="stack-tight">
      <InlineError>We couldn’t load admin permissions.</InlineError>
      <div><Button type="button" variant="secondary" disabled={load.reloading} onClick={load.reload}>Retry</Button></div>
    </div>}
    <InlineError>{action.status.message}</InlineError>
    <div className="confirm-inset">
      <h3>Always allowed</h3>
      <p className="hint">Admins can suspend and restore members, manage invitations, review reports, remove messages, and edit or cancel any Meetup. They can mention everyone in Chat.</p>
    </div>
    <p className="hint">Only you can change another admin’s access, transfer ownership, close the community, or enable paid features.</p>
  </section>;
}
