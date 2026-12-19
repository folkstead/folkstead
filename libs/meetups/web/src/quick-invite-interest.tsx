import { useRouter } from "@tanstack/react-router";
import { useContext, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { quickInviteSchema } from "@folkstead/contracts/quick-invite";
import type { QuickInvite } from "@folkstead/contracts/quick-invite";
import { Button, InlineError } from "@folkstead/ui/controls";
import { accessDenied, api, ApiError, NoticeContext, useAction, useCreateOperation, useUnsaved } from "#platform/web";
import { quickInvitePath } from "./quick-invite-resource";

export function useQuickInviteWrite() {
  const action = useAction();
  const operation = useCreateOperation();
  const router = useRouter();
  const notify = useContext(NoticeContext);
  const [uncertain, setUncertain] = useState(false);
  const retry = useRef<() => Promise<void>>();

  function write(path: string, method: string, body: object, message: string, saved: (invite: QuickInvite) => void | Promise<unknown>, stale?: (message: string) => void | Promise<unknown>) {
    const send = () => action.run(async (isCurrent) => {
      const location = router.latestLocation.pathname;
      const stillHere = () => isCurrent() && router.latestLocation.pathname === location;
      let invite: QuickInvite;
      try {
        invite = await api(path, quickInviteSchema, operation.request(body, method, path));
      } catch (error) {
        if (!stillHere()) return;
        setUncertain(!(error instanceof ApiError) || error.status >= 500);
        if (accessDenied(error)) {
          const problem = "This invite is unavailable.";
          action.setStatus({ message: problem, fields: {} });
          await stale?.(problem);
          return;
        }
        if (error instanceof ApiError && (error.code === "QUICK_INVITE_CHANGED" || error.code === "QUICK_INVITE_CLOSED")) {
          const problem = error.code === "QUICK_INVITE_CHANGED"
            ? "This invite changed. Review the latest details and try again."
            : "This invite is closed.";
          action.setStatus({ message: problem, fields: {} });
          await stale?.(problem);
          return;
        }
        throw error;
      }
      operation.complete();
      setUncertain(false);
      retry.current = undefined;
      if (!stillHere()) return;
      notify(message);
      await saved(invite);
    });
    retry.current = send;
    return send();
  }
  return { ...action, write, uncertain, retry: () => retry.current?.() };
}

export type InviteMessageAction = (organizer: QuickInvite["organizer"]) => ReactNode;

export function QuickInviteInterest({ community, invite, onChanged, onStale, messageAction }: {
  community: Community;
  invite: Pick<QuickInvite, "id" | "version" | "interested" | "organizer" | "title">;
  onChanged: (invite: QuickInvite) => void | Promise<unknown>;
  onStale?: (message: string) => void | Promise<unknown>;
  messageAction?: InviteMessageAction;
}) {
  const action = useQuickInviteWrite();
  useUnsaved(false, action.pending);
  return <div className="stack-tight">
    <p className="hint">{hasFeature(community, "attendee-names")
      ? "Only the organizer sees names. Your attendance privacy setting applies."
      : "Members see the interest count."}</p>
    <div className="row">
      <Button type="button" variant="secondary" pending={action.pending} disabled={action.pending} aria-pressed={invite.interested}
        onClick={() => void action.write(quickInvitePath(community.id, invite.id) + "/interest", "PUT",
          { interested: !invite.interested, expectedVersion: invite.version }, invite.interested ? "Interest withdrawn" : "Interest saved", onChanged, onStale)}>
        {invite.interested ? "Interested · Undo" : "I’m interested"}
      </Button>
      {invite.interested && messageAction?.(invite.organizer)}
    </div>
    <InlineError>{action.status.message}</InlineError>
  </div>;
}
