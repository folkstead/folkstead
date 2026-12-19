import { useContext, useState } from "react";
import type { FormEvent } from "react";
import { meetupFeedbackMaxLength, saveMeetupFeedbackSchema } from "@folkstead/contracts/meetup";
import type { MeetupDetail, MeetupFeedback } from "@folkstead/contracts/meetup";
import { Button, Field, InlineError, Notice, SectionHeading } from "@folkstead/ui/controls";
import { NoticeContext, useUnsaved } from "#platform/web";
import { useMeetupWrite } from "./resource";

type Shared = {
  meetup: MeetupDetail;
  path: string;
  refreshing: boolean;
  refresh: () => Promise<void>;
  refreshError: string;
  denyAccess: () => Promise<void>;
};
type AuthorFeedback = Extract<MeetupFeedback, { role: "author" }>;
type OrganizerFeedback = Extract<MeetupFeedback, { role: "organizer" }>;

export function MeetupFeedbackPanel({ feedback, ...shared }: Shared & { feedback: MeetupFeedback }) {
  return (
    <section className="panel stack meetup-info" aria-label="Private feedback">
      <SectionHeading><h2>Private Feedback</h2></SectionHeading>
      {feedback.role === "organizer" ? <OrganizerNotes feedback={feedback} /> : <AuthorNote feedback={feedback} {...shared} />}
    </section>
  );
}

function OrganizerNotes({ feedback }: { feedback: OrganizerFeedback }) {
  return (
    <div className="stack">
      <p>Only you can read feedback members send about this meetup.</p>
      {feedback.notes.length === 0 ? <p>No feedback yet.</p> : feedback.notes.map((note, index) => (
        <div key={index} className="stack-tight">
          <h3>{note.authorDisplayName}</h3>
          <p className="reading-text">{note.body}</p>
        </div>
      ))}
    </div>
  );
}

function AuthorNote({ feedback, meetup, path, refreshing, refresh, refreshError, denyAccess }: Shared & { feedback: AuthorFeedback }) {
  const [draft, setDraft] = useState<string>();
  const [confirming, setConfirming] = useState(false);
  const action = useMeetupWrite(denyAccess, refresh);
  const notice = useContext(NoticeContext);
  const { note, canWrite } = feedback;
  const expectedVersion = note?.version ?? 0;
  const body = draft ?? note?.body ?? "";
  useUnsaved(body !== (note?.body ?? "") || confirming || action.uncertain, action.pending);
  const organizer = meetup.organizerDisplayName ?? "the organizer";
  const busy = action.pending || refreshing || !!refreshError || action.uncertain;

  function save(value: string | null, message: string) {
    if (busy) return;
    const input = saveMeetupFeedbackSchema.safeParse({ body: value, expectedVersion });
    if (!input.success) {
      action.setStatus({ message: "", fields: { body: [input.error.issues[0]?.message ?? "Write your feedback."] } });
      return;
    }
    void action.write(path + "/feedback", "PUT", input.data, async () => {
      setDraft(undefined);
      setConfirming(false);
      notice(message);
      await refresh();
    }, async () => {
      setConfirming(false);
      await refresh();
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save(body, note ? "Feedback saved." : "Feedback sent.");
  }

  const deleteControls = note && <>
    <div className="row">
      <Button type="button" variant="danger" disabled={busy || confirming} onClick={() => setConfirming(true)}>Delete feedback</Button>
    </div>
    {confirming && <Notice tone="danger">
      <p>Delete your feedback? {organizer} won’t be able to read it anymore.</p>
      <div className="row">
        <Button type="button" variant="danger" disabled={busy} onClick={() => save(null, "Feedback deleted.")}>Yes, delete feedback</Button>
        <Button type="button" variant="secondary" disabled={action.pending} onClick={() => setConfirming(false)}>Keep feedback</Button>
      </div>
    </Notice>}
  </>;
  const problems = <>
    <InlineError>{action.status.message}</InlineError>
    {action.uncertain && <div className="stack-tight">
      <p className="hint">Your feedback may have been saved. Retry the same request to check.</p>
      <div><Button type="button" variant="secondary" disabled={action.pending || refreshing || !!refreshError}
        onClick={() => void action.retry()}>Retry feedback</Button></div>
    </div>}
  </>;

  if (!canWrite) return (
    <div className="stack" aria-busy={action.pending}>
      <p>Private feedback isn’t available for this meetup.</p>
      {note && <>
        <p className="hint">Your earlier feedback is still saved.</p>
        <p className="reading-text">{note.body}</p>
        {deleteControls}
      </>}
      {problems}
    </div>
  );
  return (
    <div className="stack" aria-busy={action.pending}>
      <p>Only {organizer} can read this. Your community name shows with it.</p>
      <form className="form-stack" onSubmit={submit} noValidate>
        <Field as="textarea" label="Your feedback" hint="Up to 2,000 characters. You can edit or delete it later."
          error={action.status.fields.body?.[0]}
          controlProps={{ name: "body", value: body, rows: 4, maxLength: meetupFeedbackMaxLength, disabled: busy,
            onChange: (event) => setDraft(event.target.value) }} />
        <div className="row">
          <Button type="submit" disabled={busy}>{note ? "Save feedback" : "Send feedback"}</Button>
        </div>
      </form>
      {deleteControls}
      {problems}
    </div>
  );
}
