import { useContext, useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { ZodType } from "zod";
import { chatReportFeedLabels, chatReportNoteMaxLength } from "@folkstead/contracts/chat-reports";
import type { ChatReportItem, ChatReportOutcome } from "@folkstead/contracts/chat-reports";
import { Button, Chip, EmptyState, Field, InlineError, SectionHeading } from "@folkstead/ui/controls";
import { api, ApiError, formatDay, NoticeContext, useCreateOperation, useOlderPages } from "#platform/web";
import { chatPhotoUrl } from "#messaging/web";

/** Owners and staff review the same report shape; staff reports add the community's name. */
export type ReviewedReport = ChatReportItem & { communityName?: string };
export type ReviewOutcome<Value extends ChatReportOutcome = ChatReportOutcome> = { value: Value; label: string };

const outcomeLabels: Record<ChatReportOutcome, string> = {
  "no-action": "No action needed",
  "message-removed": "Message removed",
  "member-action": "Member access changed",
  "community-suspended": "Community suspended",
  "account-suspended": "Account suspended",
};

export const ownerOutcomes: readonly ReviewOutcome[] = (["no-action", "message-removed", "member-action"] as const)
  .map((value) => ({ value, label: outcomeLabels[value] }));
// Owners cannot remove a direct message, so a direct-message report offers no removal outcome.
export const directOwnerOutcomes: readonly ReviewOutcome[] = ownerOutcomes.filter(({ value }) => value !== "message-removed");
export const staffOutcomes: readonly ReviewOutcome[] = (["no-action", "community-suspended", "account-suspended"] as const)
  .map((value) => ({ value, label: outcomeLabels[value] }));

const feedLabel = (report: ChatReportItem) => chatReportFeedLabels[report.feed];
const reporterName = (report: ChatReportItem) => report.reporterDisplayName ?? "Former member";
const reportedName = (report: ChatReportItem) => report.reportedDisplayName ?? "Former member";

function ReportAttribution({ report }: { report: ReviewedReport }) {
  return <>
    <p className="hint">{report.communityName ? report.communityName + " · " : ""}{feedLabel(report)}</p>
    <p className="meta">{report.feed === "meetup-photo" ? "Reported" : "Sent"} <time dateTime={report.submittedAt}>{formatDay(report.submittedAt)}</time> · {report.expired
      ? "Evidence expired"
      : <>Expires <time dateTime={report.expiresAt}>{formatDay(report.expiresAt)}</time></>}</p>
  </>;
}

function StatusChip({ report }: { report: ChatReportItem }) {
  return <Chip tone={report.status === "resolved" ? "success" : undefined}>{report.status === "resolved" ? "Resolved" : "Open"}</Chip>;
}

export function ReportList<T extends ReviewedReport>({ initial, loadMore, link }: {
  initial: { items: T[]; nextCursor: string | null };
  loadMore: (cursor: string) => Promise<{ items: T[]; nextCursor: string | null }>;
  /** Wraps a row's content in the link to that report's page. */
  link: (report: T, content: ReactNode) => ReactNode;
}) {
  const pages = useOlderPages<T>(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function more() {
    if (!pages.nextCursor || pending) return;
    setPending(true);
    setError("");
    try {
      pages.append(await loadMore(pages.nextCursor));
    } catch {
      setError("We couldn’t load more reports. Try again.");
    } finally {
      setPending(false);
    }
  }
  if (pages.items.length === 0) return <EmptyState title="No reports">Reports about messages and photos will appear here.</EmptyState>;
  return <section aria-label="Reports" aria-busy={pending} className="stack">
    <ul className="panel item-rows report-rows">
      {pages.items.map((report) => <li key={report.id}>{link(report, <>
        <span className="item-title">{reporterName(report)} reported {reportedName(report)}</span>
        <ReportAttribution report={report} />
        <StatusChip report={report} />
      </>)}</li>)}
    </ul>
    <InlineError>{error}</InlineError>
    {pages.nextCursor && <div><Button type="button" variant="secondary" pending={pending} onClick={() => void more()}>Load more</Button></div>}
  </section>;
}

export function ReportDetailView<T extends ReviewedReport>({ initial, path, schema, outcomes, messageLink, guidance }: {
  initial: T;
  /** The report's API path; the detail is read from it and resolved at `${path}/resolve`. */
  path: string;
  schema: ZodType<T>;
  outcomes: readonly ReviewOutcome[] | ((report: T) => readonly ReviewOutcome[]);
  messageLink: (report: T) => ReactNode;
  guidance: ReactNode;
}) {
  const [report, setReport] = useState(initial);
  const [outcome, setOutcome] = useState<ChatReportOutcome | "">("");
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const operation = useCreateOperation();
  const setNotice = useContext(NoticeContext);
  const inFlight = useRef(false);
  const status = useRef<HTMLHeadingElement>(null);
  const focusStatus = useRef(false);
  const headingId = useId();
  const legendId = useId();
  const evidence = report.evidence;
  const photoReport = report.feed === "meetup-photo";

  useEffect(() => {
    // The form that had focus is gone; the outcome heading takes it so the result is announced.
    if (focusStatus.current && report.status === "resolved") {
      focusStatus.current = false;
      status.current?.focus();
    }
  }, [report]);

  async function resolve() {
    if (inFlight.current || !outcome) return;
    inFlight.current = true;
    setPending(true);
    setError("");
    const body = { outcome, expectedVersion: report.version, ...(note.trim() ? { note: note.trim() } : {}) };
    try {
      const resolved = await api(path + "/resolve", schema, operation.request(body, "POST", path + "/resolve"));
      operation.complete();
      focusStatus.current = true;
      setReport(resolved);
      setNotice("Report resolved.");
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "CHAT_REPORT_VERSION_CONFLICT") {
        operation.complete();
        try {
          const latest = await api(path, schema, { cache: "no-store" });
          setReport(latest);
          setError(latest.status === "resolved" ? "This report was already resolved." : "This report changed. Review it, then resolve it again.");
        } catch {
          setError("This report changed. Reload the page, then try again.");
        }
      } else {
        setError("We couldn’t resolve this report. Try again.");
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return <div className="stack report-review">
    <section className="panel stack" aria-labelledby={headingId}>
      <div className="stack-tight">
        <SectionHeading><h2 id={headingId}>{photoReport ? "Reported Photo" : "Reported Message"}</h2></SectionHeading>
        <ReportAttribution report={report} />
      </div>
      <p>Reported by <strong>{reporterName(report)}</strong> about {photoReport ? "a photo from" : "a message from"} <strong>{reportedName(report)}</strong>.</p>
      {evidence && !report.expired
        ? <>
          {evidence.text && <blockquote className="chat-report-quote reading-text">{evidence.text}</blockquote>}
          {evidence.photo && <img className="chat-report-photo" src={chatPhotoUrl(path)} alt="The reported photo" width={evidence.photo.width} height={evidence.photo.height} />}
          {evidence.attachment && <p>{evidence.attachment.kind === "meetup-photo" ? "Meetup" : evidence.attachment.kind === "meetup" ? "Shared Meetup" : "Shared discussion"}: {evidence.attachment.title}</p>}
        </>
        : <p>{photoReport ? "The photo evidence" : "The reported text"} expired on {formatDay(report.expiresAt)} and is no longer available.</p>}
      <div className="stack-tight">
        <h3>Reason</h3>
        {report.reason ? <p className="reading-text">{report.reason}</p> : <p className="hint">No reason was given.</p>}
      </div>
      {messageLink(report)}
    </section>
    {report.status === "resolved"
      ? <section className="panel stack" aria-labelledby={headingId + "-resolved"}>
        <SectionHeading><h2 id={headingId + "-resolved"} ref={status} tabIndex={-1}>Resolved</h2></SectionHeading>
        <div className="stack-tight">
          <p><strong className="item-title">{report.outcome === "message-removed" && photoReport ? "Photo removed" : report.outcome ? outcomeLabels[report.outcome] : "Resolved"}</strong></p>
          {report.resolvedAt && <p className="meta">Resolved <time dateTime={report.resolvedAt}>{formatDay(report.resolvedAt)}</time></p>}
        </div>
        {report.note && <p className="reading-text">{report.note}</p>}
        {error && <p className="hint" role="status">{error}</p>}
      </section>
      : <form className="panel form-stack" aria-labelledby={headingId + "-resolve"} aria-busy={pending} onSubmit={(event) => { event.preventDefault(); void resolve(); }}>
        <SectionHeading><h2 id={headingId + "-resolve"}>Resolve Report</h2></SectionHeading>
        <p>Resolving a report records the outcome only. It doesn’t remove the {photoReport ? "photo" : "message"} or change anyone’s access.</p>
        {guidance}
        <fieldset className="theme-field" disabled={pending} aria-labelledby={legendId}>
          <legend id={legendId}>Outcome</legend>
          <div className="stack-tight">
            {(typeof outcomes === "function" ? outcomes(report) : outcomes).map((option) => <label key={option.value} className="check check-row">
              <input type="radio" name="outcome" value={option.value} checked={outcome === option.value} onChange={() => setOutcome(option.value)} />
              <span>{photoReport && option.value === "message-removed" ? "Photo removed" : option.label}</span>
            </label>)}
          </div>
        </fieldset>
        <Field as="textarea" label="Note (optional)" controlProps={{ value: note, rows: 3, maxLength: chatReportNoteMaxLength, disabled: pending, onChange: (event) => setNote(event.target.value) }} />
        <InlineError>{error}</InlineError>
        <div><Button type="submit" pending={pending} disabled={!outcome}>Mark resolved</Button></div>
      </form>}
  </div>;
}
