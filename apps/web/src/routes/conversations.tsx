import { Link, useRouter } from "@tanstack/react-router";
import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import type { Community } from "../../../../libs/contracts/src/community";
import {
  createReplySchema,
  createThreadSchema,
  replyPageSchema,
  replySchema,
  threadPageSchema,
  threadSchema,
} from "../../../../libs/contracts/src/conversation";
import type { Reply, Thread } from "../../../../libs/contracts/src/conversation";
import { Avatar, BackLink, Button, EmptyState, Field, PageHeader } from "../../../../libs/ui/src/controls";
import { api, communityPath } from "../api";
import { stageChatThread } from "../features/chat/draft-store";
import { NoticeContext, useAction, useCreateOperation, useOlderPages, useRefreshedResource } from "../state";

export function threadsPath(communityId: string) {
  return communityPath(communityId) + "/threads";
}

export function threadPath(communityId: string, threadId: string) {
  return threadsPath(communityId) + "/" + encodeURIComponent(threadId);
}

const postedAt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function Author({ post }: { post: Reply }) {
  return (
    <div className="row">
      <Avatar name={post.authorDisplayName} />
      <div>
        <div className="author">{post.authorDisplayName}</div>
        <time className="meta" dateTime={post.createdAt}>{postedAt.format(new Date(post.createdAt))}</time>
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
      <PageHeader eyebrow={community.name} title="Discussions" actions={hasTopics
        ? <Button asChild variant="secondary"><a href="#start-discussion">Start a discussion</a></Button> : undefined}>Ask a question, share an idea, or decide something together.</PageHeader>
      <div className="layout">
        {hasTopics ? <section className="panel discussion-list" aria-labelledby="recent-discussions" aria-busy={more.pending || refreshing}>
          <div className="discussion-list-heading">
            <h2 className="anchor-target" id="recent-discussions" tabIndex={-1}>Recent Discussions</h2>
            <Button variant="quiet" aria-busy={refreshing} aria-disabled={refreshing} onClick={() => {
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
                  <p className="discussion-excerpt">{thread.body}</p>
                </article>
              </li>
            ))}
          </ul>
          {more.status.message && <p className="error" role="alert">{more.status.message}</p>}
          {refreshError && <p className="error" role="alert">{refreshError}</p>}
          {page.reset && <p className="hint" role="status">Showing the latest discussions. Load older discussions again.</p>}
          {page.nextCursor && <div><Button variant="secondary" aria-busy={refreshing || more.pending} aria-disabled={refreshing || more.pending} onClick={() => {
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
            <Field as="textarea" label="Your message" error={bodyError} controlProps={{ name: "body", value: body, onChange: (event) => setBody(event.target.value), maxLength: 3_000, required: true, disabled: pending }} />
            <div className="row spread">
              <p className="hint">Posting as {community.membership.displayName}</p>
              <Button type="submit" disabled={pending}>Post discussion</Button>
            </div>
            {status.message && <p className="error" role="alert">{status.message}</p>}
          </form>
        </section>
      </div>
    </>
  );
}

export function ThreadPage({ community, thread, initial }: {
  community: Community;
  thread: Thread;
  initial: z.infer<typeof replyPageSchema>;
}) {
  const [body, setBody] = useState("");
  const [replied, setReplied] = useState(false);
  const page = useOlderPages(initial);
  const router = useRouter();
  const operation = useCreateOperation();
  const { pending, status, setStatus, run } = useAction();
  const more = useAction();
  const notice = useContext(NoticeContext);
  const replyId = useId();
  const path = threadPath(community.id, thread.id) + "/replies";

  useEffect(() => {
    if (!replied || pending) return;
    document.getElementById(replyId)?.focus();
    setReplied(false);
  }, [replied, pending, replyId]);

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

  const bodyError = status.fields.body?.[0];
  return (
    <div className="discussion-thread stack">
      <BackLink><Link to="/c/$slug/conversations" params={{ slug: community.slug }}>Back to Discussions</Link></BackLink>
      <PageHeader eyebrow={community.name} title={thread.title} />
      <article className="panel post">
        <Author post={thread} />
        <p className="reading-text">{thread.body}</p>
        <div className="post-actions">
          <Button type="button" variant="secondary" onClick={() => {
            stageChatThread(community.id, { id: thread.id, title: thread.title });
            void router.navigate({ to: "/c/$slug/chat", params: { slug: community.slug } });
          }}>Share in Community Chat</Button>
        </div>
      </article>
      <section className="panel form-stack" aria-busy={pending || more.pending}>
        <h2>Replies</h2>
        {page.items.length ? <ul className="reply-list">
          {page.items.map((reply) => (
            <li className="post" key={reply.id}>
              <Author post={reply} />
              <p className="reading-text">{reply.body}</p>
            </li>
          ))}
        </ul> : <p className="hint">No replies yet.</p>}
        {more.status.message && <p className="error" role="alert">{more.status.message}</p>}
        {page.reset && <p className="hint">Showing the latest replies. Load older replies again.</p>}
        {page.nextCursor && <div><Button variant="secondary" disabled={more.pending} onClick={() => void more.run(async () => {
          const next = await api(path + "?cursor=" + page.nextCursor, replyPageSchema);
          page.append(next);
        })}>Load more replies</Button></div>}
        <form className="form-stack reply-form" data-release-editing={body !== "" || pending || undefined} onSubmit={submit}>
          <Field as="textarea" label="Reply to this discussion" error={bodyError} controlProps={{ id: replyId, name: "body", value: body, onChange: (event) => setBody(event.target.value), maxLength: 1_000, required: true, disabled: pending }} />
          <div className="row spread">
            <p className="hint">Posting as {community.membership.displayName}</p>
            <Button type="submit" disabled={pending}>Reply</Button>
          </div>
          {status.message && <p className="error" role="alert">{status.message}</p>}
        </form>
      </section>
    </div>
  );
}
