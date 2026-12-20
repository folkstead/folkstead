import { Link, useRouter } from "@tanstack/react-router";
import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import {
  createReplySchema,
  createThreadSchema,
  replyPageSchema,
  replySchema,
  threadDetailSchema,
  threadPageSchema,
  threadSchema,
} from "#discussions/contracts";
import type { Reply } from "#discussions/contracts";
import { Avatar, Button, Chip, EmptyState, Field, InlineError, PageActionButton, PageHeader, SectionHeading } from "@folkstead/ui/controls";
import { Tray } from "@folkstead/ui/tray";
import { Icon } from "@folkstead/ui/icons";
import { usePhone } from "@folkstead/ui/media-query";
import { useOnScreenKeyboard } from "@folkstead/ui/on-screen-keyboard";
import { Sheet } from "@folkstead/ui/sheet";
import type { PageAction } from "@folkstead/ui/page-title";
import { chatPhotoQuote } from "@folkstead/contracts/chat";
import { messagePlainText } from "@folkstead/contracts/message-markdown";
import { api, formatNearPosted, formatNearPostedInline, NearTime, NoticeContext, UpdateNotice, useAction, useCreateOperation, useLivePage, useOlderPages, useRefreshedRead, useRefreshedResource, useUnsaved } from "#platform/web";
import { ChatPhoto, MessageText, PhotoPicker, stageChatThread, useFormPhoto, useMentionSuggestions } from "#messaging/web";
import { readThread, threadPath, threadsPath } from "./resource";
import type { OpenThread } from "./resource";

/** A post's text and, below it, its photo, which opens full size from `postPath`. */
function PostBody({ post, postPath }: { post: Reply; postPath: string }) {
  return <>
    {post.body && <MessageText body={post.body} mentions={post.mentions} />}
    {post.photo && <ChatPhoto message={post} photo={post.photo} messagePath={postPath} name={post.authorDisplayName} />}
  </>;
}

function Author({ post, nameId }: { post: Reply; nameId?: string }) {
  return (
    <div className="row">
      <Avatar name={post.authorDisplayName} />
      <div>
        <div className="author" id={nameId}>{post.authorDisplayName}</div>
        <NearTime className="meta" at={post.createdAt} format={formatNearPosted} />
        {post.mentionsYou && <span className="sr-only">Mentions you</span>}
      </div>
    </div>
  );
}

export function ConversationsPage({ community, initial }: {
  community: Community;
  initial: z.infer<typeof threadPageSchema>;
}) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [posted, setPosted] = useState(false);
  const [startOpen, setStartOpen] = useState(false);
  const phone = usePhone();
  // Widening hands the draft to the inline form. Narrowing again starts with the sheet closed.
  if (!phone && startOpen) setStartOpen(false);
  const sheetOpen = phone && startOpen;
  const sheetId = useId();
  const opener = useRef<HTMLButtonElement>(null);
  const mention = useMentionSuggestions({ communityId: community.id, everyone: false, enabled: !phone || sheetOpen, value: body, maxLength: 3_000, onValueChange: setBody });
  const router = useRouter();
  const path = threadsPath(community.id);
  const [announcement, setAnnouncement] = useState("");
  const refocus = useRef<HTMLElement>();
  const resource = useRefreshedResource(initial, path, threadPageSchema, {
    failureMessage: "We couldn’t refresh discussions. Try again.",
    onDenied: () => router.invalidate(),
    keepEqual: true,
    beforeApply({ changed, manual }) {
      if (changed) {
        const focused = document.activeElement;
        refocus.current = focused instanceof HTMLElement && focused.closest(".discussion-list, .discussion-start-tray") ? focused : undefined;
      }
      setAnnouncement(changed ? "Discussions updated." : manual ? "No new activity." : "");
    },
  });
  const { data: latest, refreshing, refreshError } = resource;
  const page = useOlderPages(latest);
  const operation = useCreateOperation();
  const { pending, status, setStatus, run } = useAction();
  const photo = useFormPhoto({ place: "discussion", enabled: latest.photosEnabled, busy: pending });
  const hasDraft = Boolean(title || body || photo.photo);
  const more = useAction();
  const notice = useContext(NoticeContext);
  const { report } = useLivePage("discussions", resource);
  // A new first page drops the pages loaded after it, so a member who has read further is asked first, like one with a draft.
  useUnsaved(hasDraft || page.items.length > latest.items.length, pending || more.pending, report);
  const refreshHeading = useRef<HTMLHeadingElement>(null);

  // A refresh can reorder rows; keep a focused topic link on its topic, or fall back to the list heading.
  useLayoutEffect(() => {
    const previous = refocus.current;
    if (!previous) return;
    refocus.current = undefined;
    if (document.activeElement === previous) return;
    const id = previous.dataset["threadId"];
    const link = id && Array.from(document.querySelectorAll<HTMLElement>("[data-thread-id]")).find((candidate) => candidate.dataset["threadId"] === id);
    (link || refreshHeading.current)?.focus();
  }, [latest]);

  useEffect(() => {
    if (!posted) return;
    const heading = document.getElementById("recent-discussions");
    if (heading) {
      heading.focus();
      setPosted(false);
    }
  }, [posted, page.items.length]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // A chosen photo stands in for its id until it is uploaded, so the text may be empty.
    const result = createThreadSchema.safeParse({ title, body, ...(photo.photo ? { photoId: photo.photo.uploadKey } : {}) });
    if (!result.success) {
      setStatus({ message: "Complete the highlighted fields.", fields: z.flattenError(result.error).fieldErrors });
      return;
    }
    void run(async (isCurrent) => {
      try {
        const photoId = await photo.upload(path + "/photos");
        await api(path, threadSchema, operation.request({ ...result.data, ...(photoId ? { photoId } : {}) }));
      } catch (error) {
        if (photo.refused(error)) return;
        throw error;
      }
      if (!isCurrent()) return;
      operation.complete();
      photo.clear();
      setTitle("");
      setBody("");
      setStartOpen(false);
      notice("Discussion posted.");
      await router.invalidate();
      setPosted(true);
    });
  }

  const titleError = status.fields.title?.[0];
  const bodyError = status.fields.body?.[0];
  const hasTopics = page.items.length > 0;
  const start: PageAction = { label: "Start a discussion", icon: "plus", link: <a href="#start-discussion" /> };
  const excerpt = (thread: Reply) => messagePlainText(thread.body) || thread.body || (thread.photo ? chatPhotoQuote : "");
  const form = <form className="form-stack discussion-create-form" aria-busy={pending} onSubmit={submit}>
    <Field label="Topic" error={titleError} controlProps={{ name: "title", value: title, onChange: (event) => setTitle(event.target.value), maxLength: 120, required: true, disabled: pending }} />
    <div className="mention-field">
      <Field as="textarea" label={photo.photo ? "Your message (optional)" : "Your message"} error={bodyError} controlProps={{ name: "body", value: body, ...mention.inputProps, onPaste: photo.onPaste, maxLength: 3_000, required: !photo.photo, disabled: pending }} />
      {mention.list}
    </div>
    <PhotoPicker field={photo} disabled={pending} />
    <div className={sheetOpen ? "dialog-actions" : undefined}>
      <InlineError>{status.message}</InlineError>
      <div className="row spread">
        <p className="hint">Posting as {community.membership.displayName}</p>
        <Button type="submit" pending={pending}>Post discussion</Button>
      </div>
    </div>
  </form>;
  return (
    <>
      <PageHeader eyebrow={community.name} title="Discussions" actions={hasTopics && !phone ? [start] : undefined}>
        Ask a question, share an idea, or decide something together.
      </PageHeader>
      <div className="layout" data-release-editing={hasDraft || pending || undefined}>
        {hasTopics ? <section className="panel discussion-list" aria-labelledby="recent-discussions" aria-busy={more.pending || refreshing}>
          <div className="discussion-list-heading">
            <SectionHeading><h2 className="anchor-target" id="recent-discussions" tabIndex={-1} ref={refreshHeading}>Recent Discussions</h2></SectionHeading>
            <Button variant="quiet" pending={refreshing} aria-disabled={refreshing} onClick={() => {
              if (refreshing) return;
              setAnnouncement("");
              void resource.refresh();
            }}>Refresh</Button>
          </div>
          <p className="hint">Latest activity first.</p>
          <p className="sr-only" role="status">{announcement}</p>
          <ul className="item-rows">
            {page.items.map((thread) => (
              <li key={thread.id}>
                <article className="discussion-row linked-card">
                  <Avatar name={thread.authorDisplayName} />
                  <h3><Link to="/c/$slug/conversations/$threadId" params={{ slug: community.slug, threadId: thread.id }} data-thread-id={thread.id}>{thread.title}</Link></h3>
                  <p className="meta"><span>{thread.authorDisplayName}</span> · <span className="nowrap">{thread.replyCount === 0 ? "No replies yet" : thread.replyCount === 1 ? "1 reply" : thread.replyCount + " replies"}</span> · <span className="discussion-activity">{thread.replyCount === 0 ? "Started" : "Last reply"} <NearTime at={thread.lastActivityAt} format={formatNearPostedInline} /></span></p>
                  <p className="discussion-excerpt">{excerpt(thread)}</p>
                </article>
              </li>
            ))}
          </ul>
          <InlineError>{more.status.message}</InlineError>
          <InlineError>{refreshError}</InlineError>
          {page.reset && <p className="hint" role="status">Showing the latest discussions. Load older discussions again.</p>}
          {page.nextCursor && <div><Button variant="secondary" pending={refreshing || more.pending} aria-disabled={refreshing || more.pending} onClick={() => {
            if (refreshing || more.pending) return;
            void more.run(async () => {
            const next = await api(path + "?cursor=" + page.nextCursor, threadPageSchema);
            page.append(next);
            });
          }}>Load more discussions</Button></div>}
        </section> : (
          <EmptyState title="No discussions yet" action={!phone && <PageActionButton action={start} />} />
        )}
        {phone && <Tray label="Start a Discussion" className="discussion-start-tray">
          {!sheetOpen && <InlineError>{status.message || photo.error}</InlineError>}
          <Button ref={opener} type="button" aria-haspopup="dialog" aria-controls={sheetOpen ? sheetId : undefined} onClick={() => setStartOpen(true)}><Icon name="plus" />Start a discussion</Button>
        </Tray>}
        {sheetOpen && <Sheet title="Start a Discussion" id={sheetId} opener={opener} onClose={() => setStartOpen(false)}>{form}</Sheet>}
        {!phone && <section className="panel">
          <div className="discussion-form-heading">
            <SectionHeading><h2 className="anchor-target" id="start-discussion" tabIndex={-1} ref={hasTopics ? undefined : refreshHeading}>Start a Discussion</h2></SectionHeading>
            {hasTopics && <a href="#recent-discussions">Browse discussions</a>}
          </div>
          {form}
        </section>}
      </div>
      <UpdateNotice message="Discussions were updated." resource={resource} focusAfter={refreshHeading} />
    </>
  );
}

const saveFailed = "We couldn’t save the outcome. Try again.";
const loadFailed = "We couldn’t load that reply. Try again.";
const repliesHeadingId = "replies-heading";
const replyElementId = (id: string) => "reply-" + id;
const outcomeControlId = (id: string) => "outcome-control-" + id;

export function ThreadPage({ community, initial }: { community: Community; initial: OpenThread }) {
  const [body, setBody] = useState("");
  const [replied, setReplied] = useState(false);
  const [saveTarget, setSaveTarget] = useState<string>();
  const [focusTarget, setFocusTarget] = useState<{ id: string; jump: boolean }>();
  const [highlighted, setHighlighted] = useState<string>();
  const router = useRouter();
  const resource = useRefreshedRead(initial, threadPath(community.id, initial.topic.id), (signal) => readThread(community.id, initial.topic.id, signal), {
    failureMessage: "We couldn’t refresh this discussion. Try again.",
    onDenied: () => router.invalidate(),
    refreshOnFocus: false,
  });
  const { topic: thread, replies } = resource.data;
  const page = useOlderPages(replies);
  const operation = useCreateOperation();
  const { pending, status, setStatus, run } = useAction();
  const more = useAction();
  const outcomeSave = useAction();
  const jumping = useAction();
  const notice = useContext(NoticeContext);
  const replyId = useId();
  const keyboard = useOnScreenKeyboard();
  const mention = useMentionSuggestions({ communityId: community.id, everyone: false, enabled: true, value: body, maxLength: 1_000, onValueChange: setBody });
  const path = threadPath(community.id, thread.id) + "/replies";
  const { outcome, canSetOutcome } = thread;
  const photo = useFormPhoto({ place: "discussion", enabled: thread.photosEnabled, busy: pending });
  const { report } = useLivePage("discussions", resource);
  // New replies drop the older ones loaded after them, so a member who has read further is asked first, like one with a draft.
  useUnsaved(body !== "" || !!photo.photo || page.items.length > replies.items.length,
    pending || more.pending || outcomeSave.pending || jumping.pending, report);
  const repliesHeading = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => {
    // The tray moves into the page as the keyboard opens. Keep the focused field in view after that move.
    const field = document.getElementById(replyId);
    if (keyboard && field && field === document.activeElement) field.scrollIntoView({ block: "nearest" });
  }, [keyboard, replyId]);

  useEffect(() => {
    if (!replied || pending) return;
    document.getElementById(replyId)?.focus();
    setReplied(false);
  }, [replied, pending, replyId]);

  useEffect(() => {
    if (!focusTarget || outcomeSave.pending) return;
    const target = document.getElementById(focusTarget.id);
    if (!target) {
      setFocusTarget(undefined);
      return;
    }
    if (focusTarget.jump) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "center" });
      setHighlighted(focusTarget.id);
    } else {
      target.focus();
    }
    setFocusTarget(undefined);
  }, [focusTarget, outcomeSave.pending, page.items.length]);

  useEffect(() => {
    if (!highlighted) return;
    const timer = window.setTimeout(() => setHighlighted(undefined), 2_000);
    return () => window.clearTimeout(timer);
  }, [highlighted]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // A chosen photo stands in for its id until it is uploaded, so the text may be empty.
    const result = createReplySchema.safeParse({ body, ...(photo.photo ? { photoId: photo.photo.uploadKey } : {}) });
    if (!result.success) {
      setStatus({ message: "Enter a reply before posting.", fields: z.flattenError(result.error).fieldErrors });
      return;
    }
    void run(async (isCurrent) => {
      try {
        const photoId = await photo.upload(threadsPath(community.id) + "/photos");
        await api(path, replySchema, operation.request({ ...result.data, ...(photoId ? { photoId } : {}) }));
      } catch (error) {
        if (photo.refused(error)) return;
        throw error;
      }
      if (!isCurrent()) return;
      operation.complete();
      photo.clear();
      setBody("");
      notice("Reply posted.");
      await router.invalidate();
      setReplied(true);
    });
  }

  function saveOutcome(control: string, replyIdToSet: string | null) {
    setSaveTarget(control);
    void outcomeSave.run(async () => {
      try {
        const value = await api(threadPath(community.id, thread.id) + "/outcome", threadDetailSchema, {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ replyId: replyIdToSet }),
        });
        notice(replyIdToSet === null ? "Outcome cleared." : outcome ? "Outcome replaced." : "Outcome marked.");
        resource.replace((shown) => ({ ...shown, topic: value }));
        jumping.setStatus({ message: "", fields: {} });
        setFocusTarget({ id: replyIdToSet === null ? repliesHeadingId : replyElementId(replyIdToSet), jump: false });
      } catch (error) {
        setFocusTarget({ id: outcomeControlId(control), jump: false });
        throw error;
      }
    }, saveFailed);
  }

  function jumpToOutcome(target: string) {
    void jumping.run(async () => {
      if (!page.items.some((reply) => reply.id === target)) {
        const found: Reply[] = [];
        let cursor = page.nextCursor;
        while (cursor && !found.some((reply) => reply.id === target)) {
          const next = await api(path + "?cursor=" + cursor, replyPageSchema);
          found.push(...next.items);
          cursor = next.nextCursor;
        }
        if (!found.some((reply) => reply.id === target)) throw new Error("Reply not found");
        page.append({ items: found, nextCursor: cursor });
      }
      setFocusTarget({ id: replyElementId(target), jump: true });
    }, loadFailed);
  }

  const bodyError = status.fields.body?.[0];
  const savingLocked = outcomeSave.pending || pending;
  const loadingLocked = more.pending || jumping.pending;
  const saveError = (control: string) => saveTarget === control && outcomeSave.status.message
    ? <InlineError>{outcomeSave.status.message}</InlineError> : null;
  return (
    <div className="discussion-thread stack">
      <PageHeader eyebrow={community.name} title={thread.title} ancestors={[
        { label: "Discussions", link: <Link to="/c/$slug/conversations" params={{ slug: community.slug }} /> },
      ]} />
      <article className="panel post" data-mentions-you={thread.mentionsYou || undefined}>
        <Author post={thread} />
        <PostBody post={thread} postPath={threadPath(community.id, thread.id)} />
        {/* Sharing leads into Chat, so it goes with Chat. */}
        {hasFeature(community, "chat") && <div className="post-actions">
          <Button type="button" variant="quiet" onClick={() => {
            stageChatThread(community.id, { id: thread.id, title: thread.title });
            void router.navigate({ to: "/c/$slug/chat", params: { slug: community.slug } });
          }}>Share in Community Chat</Button>
        </div>}
      </article>
      {outcome && <section className="panel post discussion-outcome" aria-labelledby="outcome-heading" data-mentions-you={outcome.mentionsYou || undefined}>
        <SectionHeading><h2 id="outcome-heading">Outcome</h2></SectionHeading>
        <Author post={outcome} />
        <PostBody post={outcome} postPath={path + "/" + encodeURIComponent(outcome.id)} />
        <div className="post-actions outcome-actions">
          <Button type="button" variant="secondary" disabled={loadingLocked} onClick={() => jumpToOutcome(outcome.id)}>View in replies</Button>
          {canSetOutcome && <Button type="button" variant="quiet" id={outcomeControlId("clear")} disabled={savingLocked} onClick={() => saveOutcome("clear", null)}>Clear outcome</Button>}
        </div>
        <InlineError>{jumping.status.message}</InlineError>
        {saveError("clear")}
      </section>}
      <section className="form-stack" aria-busy={pending || more.pending || jumping.pending}>
        <SectionHeading><h2 id={repliesHeadingId} tabIndex={-1} ref={repliesHeading}>Replies</h2></SectionHeading>
        {page.items.length ? <ul className="reply-list">
          {page.items.map((reply) => {
            const isOutcome = outcome?.id === reply.id;
            const nameId = "reply-author-" + reply.id;
            return (
              <li className="post" key={reply.id} id={replyElementId(reply.id)} tabIndex={-1} data-mentions-you={reply.mentionsYou || undefined} data-highlighted={highlighted === replyElementId(reply.id) || undefined}>
                <div className="reply-head">
                  <Author post={reply} nameId={nameId} />
                  {isOutcome && <Chip>Outcome</Chip>}
                </div>
                <PostBody post={reply} postPath={path + "/" + encodeURIComponent(reply.id)} />
                {canSetOutcome && !isOutcome && <div>
                  <Button type="button" variant="quiet" id={outcomeControlId(reply.id)} aria-describedby={nameId} disabled={savingLocked} onClick={() => saveOutcome(reply.id, reply.id)}>{outcome ? "Make this the outcome" : "Mark as outcome"}</Button>
                </div>}
                {saveError(reply.id)}
              </li>
            );
          })}
        </ul> : <p className="hint">No replies yet.</p>}
        <InlineError>{more.status.message}</InlineError>
        <InlineError>{resource.refreshError}</InlineError>
        {page.reset && <p className="hint">Showing the latest replies. Load older replies again.</p>}
        {page.nextCursor && <div><Button variant="secondary" disabled={loadingLocked} onClick={() => void more.run(async () => {
          const next = await api(path + "?cursor=" + page.nextCursor, replyPageSchema);
          page.append(next);
        })}>Load more replies</Button></div>}
      </section>
      <Tray label="Write a reply" className="discussion-reply-tray">
        <form className="form-stack reply-form" aria-busy={pending} data-release-editing={body !== "" || !!photo.photo || pending || undefined} onSubmit={submit}>
          <div className="mention-field">
            <Field as="textarea" label={photo.photo ? "Reply to this discussion (optional)" : "Reply to this discussion"} error={bodyError} controlProps={{ id: replyId, name: "body", value: body, ...mention.inputProps, onPaste: photo.onPaste, maxLength: 1_000, required: !photo.photo, disabled: pending }} />
            {mention.list}
          </div>
          <PhotoPicker field={photo} disabled={pending} />
          <div className="row spread">
            <p className="hint">Posting as {community.membership.displayName}</p>
            <Button type="submit" pending={pending}>Reply</Button>
          </div>
          <InlineError>{status.message}</InlineError>
        </form>
      </Tray>
      <UpdateNotice message="This discussion was updated." resource={resource} focusAfter={repliesHeading} />
    </div>
  );
}
