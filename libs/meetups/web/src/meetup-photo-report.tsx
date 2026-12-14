import { useContext, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { chatReportPreviewSchema, chatReportReasonMaxLength, chatReportReceiptSchema } from "@folkstead/contracts/chat-reports";
import type { ChatReportPreview } from "@folkstead/contracts/chat-reports";
import type { Community } from "@folkstead/contracts/community";
import { Button, Field, InlineError, Skeleton } from "@folkstead/ui/controls";
import { accessDenied, api, ApiError, NoticeContext, useCreateOperation, useLoad } from "#platform/web";

function audienceCopy(community: string, audience: ChatReportPreview["audience"]) {
  switch (audience) {
    case "owners": return `The owners of ${community} can review this report.`;
    case "moderators": return `The owner and admins of ${community} can review this report. The person you report cannot see it.`;
    case "staff": return "Folkstead staff can review this report because the photo is from this community’s only owner. Staff can see the report and its evidence.";
    case "unavailable": return "Nobody is available to review a report about this photo right now.";
  }
}

export function MeetupPhotoReport({ community, photoPath, back, sent }: {
  community: Community; photoPath: string; back: () => void; sent: () => void;
}) {
  const preview = useLoad((signal) => api(photoPath + "/report-preview", chatReportPreviewSchema, { signal, cache: "no-store" }), { key: photoPath });
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const operation = useCreateOperation();
  const notice = useContext(NoticeContext);
  const reasonId = useId();
  const active = useRef(false);
  const current = preview.state.status === "ready" ? preview.state.data : undefined;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!current || current.audience === "unavailable" || current.hasOpenReport || preview.reloading || active.current || unavailable) return;
    active.current = true;
    setPending(true);
    setError("");
    try {
      const path = photoPath + "/reports";
      await api(path, chatReportReceiptSchema, operation.request({
        expectedMessageVersion: current.messageVersion, expectedAudience: current.audience, ...(reason.trim() ? { reason: reason.trim() } : {}),
      }, "POST", path));
      operation.complete();
      notice("Report sent.");
      sent();
    } catch (caught) {
      if (accessDenied(caught)) {
        setUnavailable(true);
        setError("This photo is unavailable.");
      } else if (caught instanceof ApiError && caught.code === "CHAT_REPORT_AUDIENCE_CHANGED") {
        operation.complete();
        preview.reload();
        setError("Who can review this report changed. Review the updated details before sending.");
      } else if (caught instanceof ApiError && caught.status === 429) {
        setError("You’ve sent the most reports allowed for today. Try again tomorrow.");
      } else {
        setError("We couldn’t send your report. Try again.");
      }
    } finally {
      active.current = false;
      setPending(false);
    }
  }

  return <form className="stack-tight" onSubmit={(event) => void submit(event)} aria-busy={pending || preview.reloading}>
    <h3>Report Photo</h3>
    {preview.state.status === "loading" && <Skeleton className="meetup-photo-skeleton" />}
    {preview.state.status === "error" && <InlineError>{accessDenied(preview.state.error) ? "This photo is unavailable." : "We couldn’t load report details."}</InlineError>}
    {current && <>
      <p>{audienceCopy(community.name, current.audience)}</p>
      {current.hasOpenReport ? <p>Report sent.</p> : current.audience !== "unavailable" && <>
        <p>Reviewers can see the photo, your community name, and any reason you add for {current.evidenceDays} days.
          Backups may keep this evidence for up to {current.backupDays} more days.</p>
        <p>Reporting leaves the photo in place and keeps your report private from the uploader.</p>
        <Field as="textarea" label="Reason (optional)" controlProps={{
          id: reasonId, rows: 2, maxLength: chatReportReasonMaxLength, disabled: pending || unavailable,
          value: reason, onChange: (event) => setReason(event.target.value),
        }} />
      </>}
    </>}
    <InlineError>{error}</InlineError>
    <div className="row">
      {preview.state.status === "error" && !accessDenied(preview.state.error) &&
        <Button type="button" variant="quiet" pending={preview.reloading} onClick={preview.reload}>Retry</Button>}
      {current && !current.hasOpenReport && current.audience !== "unavailable" &&
        <Button type="submit" variant="quiet" pending={pending} disabled={unavailable || preview.reloading}>Send report</Button>}
      <Button type="button" variant="quiet" disabled={pending} onClick={back}>Cancel</Button>
    </div>
  </form>;
}
