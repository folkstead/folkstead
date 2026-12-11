import { Link, useRouter } from "@tanstack/react-router";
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
import { Button, Field, SaveNotice, PageHeader } from "../../../../libs/ui/src/controls";
import { api, communityPath } from "../api";
import { useAction, useCreateOperation, useNotice, useOlderPages } from "../state";
import { CommunityMark, communityLogo } from "./communities";

export function threadsPath(communityId: string) {
  return communityPath(communityId) + "/threads";
}

export function threadPath(communityId: string, threadId: string) {
  return threadsPath(communityId) + "/" + encodeURIComponent(threadId);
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
  const page = useOlderPages(initial);
  const router = useRouter();
  const operation = useCreateOperation();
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
      await api(path, threadSchema, operation.request(result.data));
      operation.complete();
      setTitle("");
      setBody("");
      setNotice("Discussion posted.");
      await router.invalidate();
    });
  }

  const titleError = status.fields.title?.[0];
  const bodyError = status.fields.body?.[0];
  return (
    <>
      <PageHeader eyebrow={community.name} title="Discussions">{community.purpose}</PageHeader>
      {page.items.length > 0 && <p className="hint discussion-shortcut"><a href="#recent-discussions">Browse discussions</a></p>}
      <div className="layout">
        <section className="stack" aria-busy={pending}>
          <div className="panel">
            <h2 className="anchor-target" id="start-discussion" tabIndex={-1}>Start a Discussion</h2>
            <form className="form-stack" onSubmit={submit}>
              <Field label="Topic" error={titleError} controlProps={{ name: "title", value: title, onChange: (event) => setTitle(event.target.value), maxLength: 120, required: true, disabled: pending }} />
              <Field as="textarea" label="Your message" error={bodyError} controlProps={{ name: "body", value: body, onChange: (event) => setBody(event.target.value), maxLength: 3_000, required: true, disabled: pending }} />
              <div className="row spread">
                <p className="hint">Posting as {community.membership.displayName}</p>
                <Button type="submit" disabled={pending}>Post discussion</Button>
              </div>
            </form>
            <SaveNotice>{notice}</SaveNotice>
          </div>
          {page.items.length ? <section className="stack" aria-labelledby="recent-discussions">
            <div className="row spread">
              <h2 className="anchor-target" id="recent-discussions" tabIndex={-1}>Recent Discussions</h2>
              <a className="hint" href="#start-discussion">Start a discussion</a>
            </div>
            {page.items.map((thread) => (
              <article className="panel post" key={thread.id}>
                <h2><Link to="/c/$slug/conversations/$threadId" params={{ slug: community.slug, threadId: thread.id }}>{thread.title}</Link></h2>
                <Author post={thread} />
                <p className="reading-text">{thread.body}</p>
              </article>
            ))}
          </section> : (
            <section className="empty">
              <h2>No Discussions Yet</h2>
              <p className="hint">Start a discussion to ask a question, share an idea, or make a decision together.</p>
            </section>
          )}
          {status.message && <p className="error" role="alert">{status.message}</p>}
          {page.reset && <p className="hint">Showing the latest discussions. Load older discussions again.</p>}
          {page.nextCursor && <div><Button variant="secondary" disabled={pending} onClick={() => void run(async () => {
            const next = await api(path + "?cursor=" + page.nextCursor, threadPageSchema);
            page.append(next);
          })}>Load more discussions</Button></div>}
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
  const page = useOlderPages(initial);
  const router = useRouter();
  const operation = useCreateOperation();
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
      await api(path, replySchema, operation.request(result.data));
      operation.complete();
      setBody("");
      setNotice("Reply posted.");
      await router.invalidate();
    });
  }

  const bodyError = status.fields.body?.[0];
  return (
    <>
      <Link className="back-link" to="/c/$slug/conversations" params={{ slug: community.slug }}>All discussions</Link>
      <PageHeader eyebrow={community.name} title={thread.title} />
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
            {page.reset && <p className="hint">Showing the latest replies. Load older replies again.</p>}
            {page.nextCursor && <div><Button variant="secondary" disabled={pending} onClick={() => void run(async () => {
              const next = await api(path + "?cursor=" + page.nextCursor, replyPageSchema);
              page.append(next);
            })}>Load more replies</Button></div>}
            <form className="form-stack" onSubmit={submit}>
              <Field as="textarea" label="Reply to this discussion" error={bodyError} controlProps={{ name: "body", value: body, onChange: (event) => setBody(event.target.value), maxLength: 1_000, required: true, disabled: pending }} />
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
