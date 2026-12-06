import { Link } from "@tanstack/react-router";
import { useState } from "react";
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
import { Button, Input, SaveNotice, Textarea } from "../../../../libs/ui/src/controls";
import { api, communityPath, jsonPost } from "../api";
import { useAction, useNotice } from "../state";
import { CommunityMark, communityLogo, Intro } from "./communities";

export function threadsPath(communityId: string) {
  return communityPath(communityId) + "/threads";
}

export function threadPath(communityId: string, threadId: string) {
  return threadsPath(communityId) + "/" + encodeURIComponent(threadId);
}

function byId<T extends { id: string }>(items: T[]) {
  return [...new Map(items.map((item) => [item.id, item])).values()];
}

const posted = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function Author({ post }: { post: Reply }) {
  return (
    <div className="row">
      <span className="avatar" aria-hidden="true">{Array.from(post.authorDisplayName)[0]}</span>
      <div>
        <div className="author">{post.authorDisplayName}</div>
        <time className="meta" dateTime={post.createdAt}>{posted.format(new Date(post.createdAt))}</time>
      </div>
    </div>
  );
}

function CommunityProfile({ community }: { community: Community }) {
  return (
    <aside className="preview">
      <CommunityMark name={community.name} logo={communityLogo(community)} />
      <h2>Welcome, {community.membership.displayName}.</h2>
      <p className="reading-text">This is your profile in {community.name}. Your name and memberships elsewhere stay private.</p>
      <hr className="rule" />
      <h3>Our guidelines</h3>
      <p className="reading-text small">{community.guidelines}</p>
    </aside>
  );
}

export function ConversationsPage({ community, initial }: {
  community: Community;
  initial: z.infer<typeof threadPageSchema>;
}) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [page, setPage] = useState(initial);
  const { pending, status, setStatus, run } = useAction();
  const { notice, setNotice } = useNotice();
  const path = threadsPath(community.id);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = createThreadSchema.safeParse({ title, body });
    if (!result.success) {
      setStatus({ message: "Complete the highlighted fields.", fields: z.flattenError(result.error).fieldErrors });
      return;
    }
    void run(async () => {
      setNotice("");
      const thread = await api(path, threadSchema, jsonPost(result.data));
      setPage((current) => ({ ...current, items: byId([thread, ...current.items]) }));
      setTitle("");
      setBody("");
      setNotice("Conversation posted.");
    });
  }

  const titleError = status.fields.title?.[0];
  const bodyError = status.fields.body?.[0];
  return (
    <>
      <Intro label="Conversations" title={community.name}>{community.purpose}</Intro>
      <div className="layout">
        <section className="stack" aria-busy={pending}>
          <div className="panel">
            <h2>Start a conversation</h2>
            <form className="form-stack" onSubmit={submit}>
              <label>Topic
                <Input name="title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} required disabled={pending} aria-invalid={!!titleError} aria-describedby={titleError ? "topic-error" : undefined} />
                {titleError && <span className="error" id="topic-error">{titleError}</span>}
              </label>
              <label>Your message
                <Textarea name="body" value={body} onChange={(event) => setBody(event.target.value)} maxLength={3_000} required disabled={pending} aria-invalid={!!bodyError} aria-describedby={bodyError ? "message-error" : undefined} />
                {bodyError && <span className="error" id="message-error">{bodyError}</span>}
              </label>
              <div className="row spread">
                <p className="hint">Posting as {community.membership.displayName}</p>
                <Button type="submit" disabled={pending}>Post conversation</Button>
              </div>
            </form>
            <SaveNotice>{notice}</SaveNotice>
          </div>
          {page.items.length ? page.items.map((thread) => (
            <article className="panel post" key={thread.id}>
              <Author post={thread} />
              <h2><Link to="/c/$slug/conversations/$threadId" params={{ slug: community.slug, threadId: thread.id }}>{thread.title}</Link></h2>
              <p className="reading-text">{thread.body}</p>
            </article>
          )) : (
            <section className="empty">
              <h2>The conversation starts with you.</h2>
              <p className="hint">Ask a question, share an idea, or say hello.</p>
            </section>
          )}
          {status.message && <p className="error" role="alert">{status.message}</p>}
          {page.nextCursor && <div><Button variant="secondary" disabled={pending} onClick={() => void run(async () => {
            const next = await api(path + "?cursor=" + page.nextCursor, threadPageSchema);
            setPage((current) => ({ items: byId([...current.items, ...next.items]), nextCursor: next.nextCursor }));
          })}>Load more conversations</Button></div>}
        </section>
        <CommunityProfile community={community} />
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
  const [page, setPage] = useState(initial);
  const { pending, status, setStatus, run } = useAction();
  const { notice, setNotice } = useNotice();
  const path = threadPath(community.id, thread.id) + "/replies";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = createReplySchema.safeParse({ body });
    if (!result.success) {
      setStatus({ message: "Enter a reply before posting.", fields: z.flattenError(result.error).fieldErrors });
      return;
    }
    void run(async () => {
      setNotice("");
      const reply = await api(path, replySchema, jsonPost(result.data));
      setPage((current) => ({ ...current, items: byId([reply, ...current.items]) }));
      setBody("");
      setNotice("Reply posted.");
    });
  }

  const bodyError = status.fields.body?.[0];
  return (
    <>
      <Link className="back-link" to="/c/$slug/conversations" params={{ slug: community.slug }}>All conversations</Link>
      <Intro label={community.name} title={thread.title} />
      <div className="layout">
        <section className="stack" aria-busy={pending}>
          <article className="panel post">
            <Author post={thread} />
            <p className="reading-text">{thread.body}</p>
          </article>
          <section className="panel form-stack">
            <h2>Replies</h2>
            {page.items.length ? <ul className="stack">
              {page.items.map((reply) => (
                <li className="reply post" key={reply.id}>
                  <Author post={reply} />
                  <p className="reading-text">{reply.body}</p>
                </li>
              ))}
            </ul> : <p className="hint">No replies yet.</p>}
            {page.nextCursor && <div><Button variant="secondary" disabled={pending} onClick={() => void run(async () => {
              const next = await api(path + "?cursor=" + page.nextCursor, replyPageSchema);
              setPage((current) => ({ items: byId([...current.items, ...next.items]), nextCursor: next.nextCursor }));
            })}>Load more replies</Button></div>}
            <form className="form-stack" onSubmit={submit}>
              <label>Reply to this conversation
                <Textarea name="body" value={body} onChange={(event) => setBody(event.target.value)} maxLength={1_000} required disabled={pending} aria-invalid={!!bodyError} aria-describedby={bodyError ? "reply-error" : undefined} />
                {bodyError && <span className="error" id="reply-error">{bodyError}</span>}
              </label>
              <div className="row spread">
                <p className="hint">Posting as {community.membership.displayName}</p>
                <Button type="submit" disabled={pending}>Reply</Button>
              </div>
            </form>
            {status.message && <p className="error" role="alert">{status.message}</p>}
            <SaveNotice>{notice}</SaveNotice>
          </section>
        </section>
        <CommunityProfile community={community} />
      </div>
    </>
  );
}
