import { Link, useRouter } from "@tanstack/react-router";
import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import type { Community } from "@folkstead/contracts/community";
import {
  createReplySchema,
  createThreadSchema,
  replyPageSchema,
  replySchema,
  threadDetailSchema,
  threadPageSchema,
  threadSchema,
} from "@folkstead/contracts/conversation";
import type { Reply, ThreadDetail } from "@folkstead/contracts/conversation";
import { Avatar, BackLink, Button, Chip, EmptyState, Field, PageHeader } from "@folkstead/ui/controls";
import { messagePlainText } from "@folkstead/contracts/message-markdown";
import { api, communityPath } from "../api";
import { stageChatThread } from "../features/chat/draft-store";
import { useMentionSuggestions } from "../features/chat/mention-suggestions";
import { MessageText } from "../features/chat/message-text";
import { NoticeContext, useAction, useCreateOperation, useOlderPages, useRefreshedResource } from "../state";

export function threadsPath(communityId: string) {
  return communityPath(communityId) + "/threads";
}

export function threadPath(communityId: string, threadId: string) {
  return threadsPath(communityId) + "/" + encodeURIComponent(threadId);
}

const postedAt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function Author({ post, nameId }: { post: Reply; nameId?: string }) {
  return (
    <div className="row">
      <Avatar name={post.authorDisplayName} />
      <div>
        <div className="author" id={nameId}>{post.authorDisplayName}</div>
        <time className="meta" dateTime={post.createdAt}>{postedAt.format(new Date(post.createdAt))}</time>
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
  const mention = useMentionSuggestions({ communityId: community.id, everyone: false, enabled: true, value: body, maxLength: 3_000, onValueChange: setBody });
  const router = useRouter();
  const path = threadsPath(community.id);
  const [announcement, setAnnouncement] = useState("");
  const refocus = useRef<string>();
  const resource = useRefreshedResource(initial, path, threadPageSchema, {
    failureMessage: "We couldn’t refresh discussions. Try again.",
    onDenied: () => router.invalidate(),
    keepEqual: true,
    beforeApply({ changed, manual }) {
      if (changed) {
        const focused = document.activeElement;
        refocus.current = focused instanceof HTMLElement ? focused.dataset["threadId"] : undefined;
      }
      setAnnouncement(changed ? "Discussions updated." : manual ? "No new activity." : "");
    },
  });
  const { data: latest, refreshing, refreshError } = resource;
  const page = useOlderPages(latest);
  const operation = useCreateOperation();
  const { pending, status, setStatus, run } = useAction();
  const more = useAction();
  const notice = useContext(NoticeContext);

  // A refresh can reorder rows; keep a focused topic link on its topic, or fall back to the list heading.
  useLayoutEffect(() => {
    const id = refocus.current;
    if (!id) return;
    refocus.current = undefined;
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && focused.isConnected && focused.dataset["threadId"] === id) return;
    const link = Array.from(document.querySelectorAll<HTMLElement>("[data-thread-id]")).find((candidate) => candidate.dataset["threadId"] === id);
    (link ?? document.getElementById("recent-discussions"))?.focus();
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
    const result = createThreadSchema.safeParse({ title, body });
    if (!result.success) {
      setStatus({ message: "Complete the highlighted fields.", fields: z.flattenError(result.error).fieldErrors });
      return;
    }
    void run(async () => {
      await api(path, threadSchema, operation.request(result.data));
      operation.complete();
      setTitle("");
      setBody("");
      notice("Discussion posted.");
      await router.invalidate();
      setPosted(true);
    });
  }

  const titleError = status.fields.title?.[0];
  const bodyError = status.fields.body?.[0];
  const hasTopics = page.items.length > 0;
  return (
    <>
      <PageHeader eyebrow={community.name} title="Discussions" barAction="plus" actions={hasTopics
        ? <Button asChild variant="secondary"><a href="#start-discussion">Start a discussion</a></Button> : undefined}>Ask a question, share an idea, or decide something together.</PageHeader>
      <div className="layout">
        {hasTopics ? <section className="panel discussion-list" aria-labelledby="recent-discussions" aria-busy={more.pending || refreshing}>
          <div className="discussion-list-heading">
            <h2 className="anchor-target" id="recent-discussions" tabIndex={-1}>Recent Discussions</h2>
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
                <article className="discussion-row">
                  <Avatar name={thread.authorDisplayName} />
                  <h3><Link to="/c/$slug/conversations/$threadId" params={{ slug: community.slug, threadId: thread.id }} data-thread-id={thread.id}>{thread.title}</Link></h3>
                  <p className="meta"><span className="author">{thread.authorDisplayName}</span> · <span className="nowrap">{thread.replyCount === 0 ? "No replies yet" : thread.replyCount === 1 ? "1 reply" : thread.replyCount + " replies"}</span> · <span className="nowrap">{thread.replyCount === 0 ? "Started" : "Last reply"} <time dateTime={thread.lastActivityAt}>{postedAt.format(new Date(thread.lastActivityAt))}</time></span></p>
                  <p className="discussion-excerpt">{messagePlainText(thread.body) || thread.body}</p>
                </article>
              </li>
            ))}
          </ul>
          {more.status.message && <p className="error" role="alert">{more.status.message}</p>}
          {refreshError && <p className="error" role="alert">{refreshError}</p>}
          {page.reset && <p className="hint" role="status">Showing the latest discussions. Load older discussions again.</p>}
          {page.nextCursor && <div><Button variant="secondary" pending={refreshing || more.pending} aria-disabled={refreshing || more.pending} onClick={() => {
            if (refreshing || more.pending) return;
            void more.run(async () => {
            const next = await api(path + "?cursor=" + page.nextCursor, threadPageSchema);
            page.append(next);
            });
          }}>Load more discussions</Button></div>}
        </section> : (
          <EmptyState title="No discussions yet">Start one below.</EmptyState>
        )}
        <section className="panel" aria-busy={pending}>
          <div className="discussion-form-heading">
            <h2 className="anchor-target" id="start-discussion" tabIndex={-1}>Start a Discussion</h2>
            {hasTopics && <a href="#recent-discussions">Browse discussions</a>}
          </div>
          <form className="form-stack" data-release-editing={Boolean(title || body) || pending || undefined} onSubmit={submit}>
            <Field label="Topic" error={titleError} controlProps={{ name: "title", value: title, onChange: (event) => setTitle(event.target.value), maxLength: 120, required: true, disabled: pending }} />
            <div className="mention-field">
              <Field as="textarea" label="Your message" error={bodyError} controlProps={{ name: "body", value: body, ...mention.inputProps, maxLength: 3_000, required: true, disabled: pending }} />
              {mention.list}
            </div>
            <div className="row spread">
              <p className="hint">Posting as {community.membership.displayName}</p>
              <Button type="submit" pending={pending}>Post discussion</Button>
            </div>
            {status.message && <p className="error" role="alert">{status.message}</p>}
          </form>
        </section>
      </div>
    </>
  );
}

const saveFailed = "We couldn’t save the outcome. Try again.";
const loadFailed = "We couldn’t load that reply. Try again.";
const repliesHeadingId = "replies-heading";
const replyElementId = (id: string) => "reply-" + id;
const outcomeControlId = (id: string) => "outcome-control-" + id;

export function ThreadPage({ community, thread, initial }: {
  community: Community;
  thread: ThreadDetail;
  initial: z.infer<typeof replyPageSchema>;
}) {
  const [body, setBody] = useState("");
  const [replied, setReplied] = useState(false);
  // The save response replaces the loaded detail until the route loads a newer one.
  const [saved, setSaved] = useState<{ source: ThreadDetail; value: ThreadDetail }>();
  const [saveTarget, setSaveTarget] = useState<string>();
  const [focusTarget, setFocusTarget] = useState<{ id: string; jump: boolean }>();
  const [highlighted, setHighlighted] = useState<string>();
  const page = useOlderPages(initial);
  const router = useRouter();
  const operation = useCreateOperation();
  const { pending, status, setStatus, run } = useAction();
  const more = useAction();
  const outcomeSave = useAction();
  const jumping = useAction();
  const notice = useContext(NoticeContext);
  const replyId = useId();
  const mention = useMentionSuggestions({ communityId: community.id, everyone: false, enabled: true, value: body, maxLength: 1_000, onValueChange: setBody });
  const path = threadPath(community.id, thread.id) + "/replies";
  const detail = saved?.source === thread ? saved.value : thread;
  const { outcome, canSetOutcome } = detail;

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
    const result = createReplySchema.safeParse({ body });
    if (!result.success) {
      setStatus({ message: "Enter a reply before posting.", fields: z.flattenError(result.error).fieldErrors });
      return;
    }
    void run(async () => {
      await api(path, replySchema, operation.request(result.data));
      operation.complete();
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
        setSaved({ source: thread, value });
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
    ? <p className="error" role="alert">{outcomeSave.status.message}</p> : null;
  return (
    <div className="discussion-thread stack">
      <BackLink><Link to="/c/$slug/conversations" params={{ slug: community.slug }}>Back to Discussions</Link></BackLink>
      <PageHeader eyebrow={community.name} title={thread.title} />
      <article className="panel post" data-mentions-you={thread.mentionsYou || undefined}>
        <Author post={thread} />
        <MessageText body={thread.body} mentions={thread.mentions} />
        <div className="post-actions">
          <Button type="button" variant="secondary" onClick={() => {
            stageChatThread(community.id, { id: thread.id, title: thread.title });
            void router.navigate({ to: "/c/$slug/chat", params: { slug: community.slug } });
          }}>Share in Community Chat</Button>
        </div>
      </article>
      {outcome && <section className="panel post" aria-labelledby="outcome-heading" data-mentions-you={outcome.mentionsYou || undefined}>
        <h2 id="outcome-heading">Outcome</h2>
        <Author post={outcome} />
        <MessageText body={outcome.body} mentions={outcome.mentions} />
        <div className="post-actions outcome-actions">
          <Button type="button" variant="secondary" disabled={loadingLocked} onClick={() => jumpToOutcome(outcome.id)}>View in replies</Button>
          {canSetOutcome && <Button type="button" variant="quiet" id={outcomeControlId("clear")} disabled={savingLocked} onClick={() => saveOutcome("clear", null)}>Clear outcome</Button>}
        </div>
        {jumping.status.message && <p className="error" role="alert">{jumping.status.message}</p>}
        {saveError("clear")}
      </section>}
      <section className="panel form-stack" aria-busy={pending || more.pending || jumping.pending}>
        <h2 id={repliesHeadingId} tabIndex={-1}>Replies</h2>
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
                <MessageText body={reply.body} mentions={reply.mentions} />
                {canSetOutcome && !isOutcome && <div>
                  <Button type="button" variant="quiet" id={outcomeControlId(reply.id)} aria-describedby={nameId} disabled={savingLocked} onClick={() => saveOutcome(reply.id, reply.id)}>{outcome ? "Make this the outcome" : "Mark as outcome"}</Button>
                </div>}
                {saveError(reply.id)}
              </li>
            );
          })}
        </ul> : <p className="hint">No replies yet.</p>}
        {more.status.message && <p className="error" role="alert">{more.status.message}</p>}
        {page.reset && <p className="hint">Showing the latest replies. Load older replies again.</p>}
        {page.nextCursor && <div><Button variant="secondary" disabled={loadingLocked} onClick={() => void more.run(async () => {
          const next = await api(path + "?cursor=" + page.nextCursor, replyPageSchema);
          page.append(next);
        })}>Load more replies</Button></div>}
        <form className="form-stack reply-form" data-release-editing={body !== "" || pending || undefined} onSubmit={submit}>
          <div className="mention-field">
            <Field as="textarea" label="Reply to this discussion" error={bodyError} controlProps={{ id: replyId, name: "body", value: body, ...mention.inputProps, maxLength: 1_000, required: true, disabled: pending }} />
            {mention.list}
          </div>
          <div className="row spread">
            <p className="hint">Posting as {community.membership.displayName}</p>
            <Button type="submit" pending={pending}>Reply</Button>
          </div>
          {status.message && <p className="error" role="alert">{status.message}</p>}
        </form>
      </section>
    </div>
  );
}
