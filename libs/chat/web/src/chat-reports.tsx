import { useContext, useEffect, useId, useRef, useState } from "react";
import type { FormEvent, MouseEvent } from "react";
import type { ZodType } from "zod";
import type { ChatFeed, ChatMessage, ChatPage } from "@folkstead/contracts/chat";
import { chatReportFeedLabels, chatReportPreviewSchema, chatReportReasonMaxLength, chatReportReceiptSchema } from "#chat/contracts";
import type { ChatReportMine, ChatReportPreview } from "#chat/contracts";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { BackLink, Button, Chip, EmptyState, Field, InlineError, PageHeader, Skeleton, SkeletonRegion } from "@folkstead/ui/controls";
import { api, ApiError, formatDay, NoticeContext, useCreateOperation } from "#platform/web";
import { attachmentQuote } from "./thread-messages";

type Load =
  | { status: "loading" }
  | { status: "ready"; preview: ChatReportPreview }
  | { status: "removed" | "missing" | "error" };

export function chatContextUrl(slug: string, feed: ChatFeed, messageId: string) {
  return `/c/${encodeURIComponent(slug)}/chat${feed === "announcements" ? "/announcements" : ""}?message=${encodeURIComponent(messageId)}`;
}

export function myReportsUrl(slug: string) {
  return `/c/${encodeURIComponent(slug)}/chat/reports/mine`;
}

const unavailableText = "Nobody is available to review a report about this message right now.";

function Audience({ community, preview }: { community: Community; preview: ChatReportPreview }) {
  if (preview.audience === "moderators") return <p>The owner and admins of {community.name} can review this report. The person you report cannot see it.</p>;
  if (preview.audience === "owners") return <p>This report goes to the owners of {community.name}.</p>;
  if (preview.audience === "staff") {
    return <p>This report goes to Folkstead staff, because the message is from this community’s only owner. Staff see this report only, not the rest of the community.</p>;
  }
  return <p>{unavailableText}</p>;
}

/**
 * The report panel under a message. It shows the member exactly what will be shared, and with whom, for the
 * message version the server will accept, and keeps their reason through every failure.
 */
export function ReportMessageForm({ community, thread, message, onChanged, onClose, onLink }: {
  community: Community;
  /** Where the message lives: its API path, whether it is a direct message, and how to read its page. */
  thread: { base: string; direct: boolean; pageSchema: ZodType<ChatPage> };
  message: ChatMessage;
  onChanged: (message: ChatMessage) => void;
  onClose: () => void;
  onLink: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const feedPath = thread.base;
  const path = feedPath + "/messages/" + encodeURIComponent(message.id);
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [changed, setChanged] = useState(false);
  const [reload, setReload] = useState(0);
  const operation = useCreateOperation();
  const setNotice = useContext(NoticeContext);
  const headingId = useId();
  const reasonId = useId();
  const loadedVersion = useRef<number>();
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const refresh = useRef<() => Promise<void>>(() => Promise.resolve());
  refresh.current = async () => {
    // The preview is for a newer version than the one on screen; fetch that message before offering Send.
    const page = await api(feedPath + "/messages?around=" + encodeURIComponent(message.id), thread.pageSchema);
    const latest = page.items.find((item) => item.id === message.id);
    if (!latest) throw new Error("The message was not in its own context page.");
    onChanged(latest);
  };

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void api(path + "/report-preview", chatReportPreviewSchema, { signal: controller.signal }).then(async (preview) => {
      if (controller.signal.aborted) return;
      if (loadedVersion.current !== undefined && loadedVersion.current !== preview.messageVersion) setChanged(true);
      loadedVersion.current = preview.messageVersion;
      if (preview.messageVersion > message.version) await refresh.current();
      if (!controller.signal.aborted) setLoad({ status: "ready", preview });
    }).catch((caught: unknown) => {
      if (controller.signal.aborted) return;
      if (caught instanceof ApiError && caught.status === 409) setLoad({ status: "removed" });
      else if (caught instanceof ApiError && (caught.status === 404 || caught.status === 400)) setLoad({ status: "missing" });
      else setLoad({ status: "error" });
    });
    return () => controller.abort();
  }, [path, reload]);

  // The message moved on while the panel was open, so what the preview promised is no longer what is on screen.
  const previewVersion = load.status === "ready" ? load.preview.messageVersion : undefined;
  useEffect(() => {
    if (previewVersion !== undefined && message.version > previewVersion) setReload((value) => value + 1);
  }, [previewVersion, message.version]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current || load.status !== "ready") return;
    const { preview } = load;
    if (preview.audience === "unavailable") return;
    inFlight.current = true;
    setPending(true);
    setError("");
    const text = reason.trim();
    try {
      await api(path + "/reports", chatReportReceiptSchema, operation.request({
        expectedMessageVersion: preview.messageVersion, expectedAudience: preview.audience, ...(text ? { reason: text } : {}),
      }, "POST", path));
      operation.complete();
      setNotice("Report sent.");
      if (mounted.current) onClose();
    } catch (caught) {
      if (!mounted.current) return;
      if (caught instanceof ApiError && caught.code === "CHAT_VERSION_CONFLICT") {
        operation.complete();
        setChanged(true);
        setReload((value) => value + 1);
      } else if (caught instanceof ApiError && caught.code === "CHAT_REPORT_AUDIENCE_CHANGED") {
        operation.complete();
        setError("Who can review this report changed. Review the updated details before sending.");
        setReload((value) => value + 1);
      } else if (caught instanceof ApiError && caught.code === "CHAT_REPORT_NO_REVIEWER") {
        setLoad({ status: "ready", preview: { ...preview, audience: "unavailable" } });
      } else if (caught instanceof ApiError && caught.status === 429) {
        setError("You’ve sent the most reports allowed for today. Try again tomorrow.");
      } else if (caught instanceof ApiError && caught.status === 404) {
        setLoad({ status: "missing" });
      } else {
        setError("We couldn’t send your report. Your reason is still here; send it again.");
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setPending(false);
    }
  }

  const ready = load.status === "ready" ? load.preview : undefined;
  const canSend = ready !== undefined && ready.messageVersion === message.version && ready.audience !== "unavailable" && !ready.hasOpenReport;
  const reviewers = ready?.audience === "staff" ? "Staff" : ready?.audience === "moderators" ? "Reviewers" : "Owners";
  const text = message.body ?? attachmentQuote(message);
  const mineLink = <a href={myReportsUrl(community.slug)} onClick={onLink}>My Reports</a>;
  const closeOnly = (note: string) => <>
    <p>{note}</p>
    <div className="row"><Button type="button" variant="quiet" onClick={onClose}>Close</Button></div>
  </>;

  return <form className="chat-inline-form form-stack" aria-label="Report message" aria-busy={pending || load.status === "loading"} onSubmit={(event) => void submit(event)}>
    <h3 id={headingId}>Report message</h3>
    {load.status === "loading" && <SkeletonRegion label="Loading what will be shared" className="stack-tight">
      <Skeleton shape="line" width="70%" />
      <Skeleton shape="line" width="55%" />
      <Skeleton shape="line" width="62%" />
    </SkeletonRegion>}
    {load.status === "removed" && closeOnly("This message was removed.")}
    {load.status === "missing" && closeOnly("This message is no longer available.")}
    {load.status === "error" && <>
      <InlineError>We couldn’t load the report details. Try again.</InlineError>
      <div className="row">
        <Button type="button" variant="secondary" onClick={() => { setLoad({ status: "loading" }); setReload((value) => value + 1); }}>Try again</Button>
        <Button type="button" variant="quiet" onClick={onClose}>Close</Button>
      </div>
    </>}
    {ready && ready.hasOpenReport && <>
      <p>You already reported this message.</p>
      <p>{mineLink}</p>
      <div className="row"><Button type="button" variant="quiet" onClick={onClose}>Close</Button></div>
    </>}
    {ready && !ready.hasOpenReport && ready.audience === "unavailable" && <>
      <Audience community={community} preview={ready} />
      <div className="row"><Button type="button" variant="quiet" onClick={onClose}>Close</Button></div>
    </>}
    {ready && !ready.hasOpenReport && ready.audience !== "unavailable" && <>
      <Audience community={community} preview={ready} />
      {changed && <InlineError>This message changed. Review it, then send your report again.</InlineError>}
      <div className="stack-tight">
        <p><strong>What is shared</strong></p>
        <ul className="stack-tight">
          <li>The message as it reads now:<blockquote className="chat-report-quote reading-text">
            {text}
            {message.poll && <ul>{message.poll.options.map((option) => <li key={option}>{option}</li>)}</ul>}
          </blockquote></li>
          <li>Your name in this community: {community.membership.displayName}</li>
          <li>Your reason, if you add one</li>
        </ul>
      </div>
      {thread.direct && <p className="hint">Only this message is shared, not the rest of the conversation.</p>}
      <p className="hint">{reviewers} can read the reported text for {ready.evidenceDays} days. Backups can keep it for up to {ready.backupDays} more days.</p>
      <p className="hint">The author isn’t told, and the message isn’t removed.</p>
      <Field as="textarea" label="Reason (optional)" error={error || undefined}
        controlProps={{ id: reasonId, value: reason, maxLength: chatReportReasonMaxLength, rows: 3, onChange: (event) => setReason(event.target.value) }} />
      <div className="row">
        <Button type="submit" pending={pending} disabled={!canSend}>Send report</Button>
        <Button type="button" variant="quiet" disabled={pending} onClick={onClose}>Cancel</Button>
      </div>
    </>}
  </form>;
}

export function MyReportsPage({ community, initial, navigate }: {
  community: Community; initial: ChatReportMine; navigate: (url: string) => void;
}) {
  const link = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(event.currentTarget.pathname + event.currentTarget.search);
  };
  const chat = `/c/${encodeURIComponent(community.slug)}/chat`;
  return <>
    <BackLink><a href={chat} onClick={link}>Back to Chat</a></BackLink>
    <PageHeader eyebrow={community.name} title="My Reports">Reports you sent about other members’ messages. They are kept for 30 days.</PageHeader>
    {initial.items.length === 0
      ? <EmptyState title="No reports">When you report a message, you can follow it here.</EmptyState>
      : <ul className="panel item-rows report-rows" aria-label="Your reports">
        {initial.items.map((report) => <li key={report.id}>
          <div className="report-row">
            <div className="stack-tight">
              <strong>{chatReportFeedLabels[report.feed]}</strong>
              <span className="hint">Sent {formatDay(report.submittedAt)} · Expires {formatDay(report.expiresAt)}</span>
              {report.feed !== "direct" && report.feed !== "meetup-photo" && (report.feed !== "announcements" || hasFeature(community, "announcements")) && <a href={chatContextUrl(community.slug, report.feed, report.messageId)} onClick={link}>View message in Chat</a>}
            </div>
            <Chip tone={report.status === "resolved" ? "success" : undefined}>{report.status === "resolved" ? "Resolved" : "Open"}</Chip>
          </div>
        </li>)}
      </ul>}
  </>;
}
