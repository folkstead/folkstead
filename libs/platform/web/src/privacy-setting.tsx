import { useContext, useId, useState } from "react";
import { memberSharingSchema } from "@folkstead/contracts/community";
import type { MemberSharing, UpdateMemberSharing } from "@folkstead/contracts/community";
import { Button, InlineError } from "@folkstead/ui/controls";
import { api, ApiError } from "./api";
import { accessDenied, NoticeContext, useAction } from "./state";

function putJson(body: UpdateMemberSharing): RequestInit {
  return { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

/** One independently saved choice in Edit Profile's Privacy section. */
export function PrivacySetting({ path, initial, name, label, hint, confirmation, onAccessDenied }: {
  path: string;
  initial: MemberSharing;
  name: string;
  label: string;
  hint: string;
  confirmation: (shown: boolean) => string;
  onAccessDenied: () => void | Promise<void>;
}) {
  const hintId = useId();
  const [snapshot, setSnapshot] = useState<{ base: MemberSharing; data: MemberSharing }>();
  const [stale, setStale] = useState(false);
  const setting = snapshot?.base === initial ? snapshot.data : initial;
  const action = useAction();
  const notice = useContext(NoticeContext);

  function change(shown: boolean) {
    void action.run(async (isCurrent) => {
      try {
        const data = await api(path, memberSharingSchema, putJson({ shown, expectedShown: setting.shown }));
        if (!isCurrent()) return;
        setSnapshot({ base: initial, data });
        notice(confirmation(data.shown));
      } catch (error) {
        if (!isCurrent()) return;
        if (accessDenied(error)) {
          await onAccessDenied();
          return;
        }
        if (error instanceof ApiError && error.status === 409) {
          setStale(true);
          return;
        }
        throw error;
      }
    }, "We couldn’t save that. Try again.");
  }

  function reload() {
    void action.run(async (isCurrent) => {
      try {
        const data = await api(path, memberSharingSchema, { cache: "no-store" });
        if (isCurrent()) {
          setSnapshot({ base: initial, data });
          setStale(false);
        }
      } catch (error) {
        if (!isCurrent()) return;
        if (accessDenied(error)) {
          await onAccessDenied();
          return;
        }
        throw error;
      }
    }, "We couldn’t reload that. Try again.");
  }

  return (
    <div className="stack-tight" aria-busy={action.pending}>
      <label className="check-row">
        <input type="checkbox" name={name} checked={setting.shown} disabled={action.pending || stale} aria-describedby={hintId}
          onChange={(event) => change(event.target.checked)} />
        {label}
      </label>
      <p className="hint" id={hintId}>{hint}</p>
      <InlineError>{action.status.message}</InlineError>
      {stale && <div className="stack-tight">
        <InlineError>This setting changed somewhere else. Reload it before trying again.</InlineError>
        <div><Button type="button" variant="secondary" pending={action.pending} onClick={reload}>Reload setting</Button></div>
      </div>}
    </div>
  );
}
