import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { memberReminderKinds } from "@folkstead/contracts/member-reminders";
import type { MemberReminderKind } from "@folkstead/contracts/member-reminders";
import { Button, InlineError } from "@folkstead/ui/controls";
import { accessDenied, apiAction, ApiError, useAction, useCreateOperation } from "#platform/web";

const labels = { "profile-photo": "Add a profile photo", "usual-times": "Review usual times", setup: "Ask to repeat setup" };

export function MemberReminderActions({ path, accessVersion, setNotice, onSent }: {
  path: string;
  accessVersion: number;
  setNotice: (text: string) => void;
  onSent: (kind: MemberReminderKind) => void;
}) {
  const router = useRouter();
  const action = useAction();
  const operation = useCreateOperation();
  const [sending, setSending] = useState<MemberReminderKind>();

  function send(kind: MemberReminderKind) {
    void action.run(async (current) => {
      setSending(kind);
      setNotice("");
      try {
        await apiAction(path, operation.request({ kind, expectedAccessVersion: accessVersion }));
        operation.complete();
        if (current()) {
          setNotice("Reminder requested.");
          onSent(kind);
        }
      } catch (error) {
        if (current() && (accessDenied(error) || (error instanceof ApiError && error.code === "MEMBER_ACCESS_STALE"))) {
          await router.invalidate();
        }
        throw error;
      }
    }, "We couldn’t request the reminder. Try again.");
  }

  return <div className="stack-tight">
    <h3>Send a reminder</h3>
    <div className="row">
      {memberReminderKinds.map((kind) => <Button key={kind} type="button" variant="secondary"
        pending={action.pending && sending === kind} disabled={action.pending} onClick={() => send(kind)}>
        {labels[kind]}
      </Button>)}
    </div>
    <InlineError>{action.status.message}</InlineError>
  </div>;
}
