import { Link, useRouter, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import type { Community } from "@folkstead/contracts/community";
import type { CommunityHelpQuestion } from "@folkstead/contracts/community-help";
import { Button, InlineError, PageHeader, SectionHeading } from "@folkstead/ui/controls";
import { useAction } from "#platform/web";
import { helpTopics } from "./help-content";

const communityTopicId = "community-questions";
const communityAnswerId = (id: string) => `community-question-${id}`;

export function HelpPage({ community, questions }: { community?: Pick<Community, "name" | "slug">; questions?: readonly CommunityHelpQuestion[] | null }) {
  const { hash, pathname } = useRouterState({ select: (state) => state.location });
  const router = useRouter();
  const retry = useAction();
  const content = useRef<HTMLDivElement>(null);
  const localTargetAvailable = hash === communityTopicId ? !!questions?.length : !!questions?.some(({ id }) => communityAnswerId(id) === hash);
  const topics = community && questions?.length ? [{
    id: communityTopicId,
    title: community.name,
    questions: questions.map(({ id, question, answer }) => ({
      id: communityAnswerId(id),
      question,
      answer: <p className="whitespace-pre-wrap wrap-anywhere">{answer}</p>,
    })),
  }, ...helpTopics] : helpTopics;

  useEffect(() => {
    const target = document.getElementById(hash);
    if (!target || !content.current?.contains(target)) return;
    const question = target.closest("details");
    if (question) question.open = true;
    target.focus({ preventScroll: true });
    target.scrollIntoView();
  }, [hash, pathname, localTargetAvailable]);

  return (
    <>
      <PageHeader plain title="Help" eyebrow={community?.name} back={community
        ? { label: "Home", link: <Link to="/c/$slug/home" params={{ slug: community.slug }} /> }
        : { label: "Your Communities", link: <Link to="/communities" /> }}>
        Each community chooses which features to use. On a phone, look under <strong>More</strong> for pages that aren’t in the bottom bar.
      </PageHeader>
      <div className="stack max-w-prose min-w-0 wrap-anywhere" ref={content}>
        {questions === null && <div className="stack-tight">
          <InlineError>Community questions are unavailable.</InlineError>
          <div><Button variant="secondary" pending={retry.pending} onClick={() => void retry.run(() => router.invalidate())}>Try again</Button></div>
        </div>}
        <nav aria-label="Help topics">
          <ul className="flex flex-wrap gap-x-4">
            {topics.map(({ id, title }) => (
              <li key={id}><Link to="." activeOptions={{ includeHash: true }} hash={id} className="inline-flex min-h-11 items-center">{title}</Link></li>
            ))}
          </ul>
        </nav>
        {topics.map(({ id, title, questions }) => (
          <section className="stack-tight min-w-0" key={id} aria-labelledby={id}>
            {id === communityTopicId
              ? <h2 id={id} tabIndex={-1} className="mb-2 wrap-anywhere">{title}</h2>
              : <SectionHeading><h2 id={id} tabIndex={-1}>{title}</h2></SectionHeading>}
            <div className="divide-y divide-border">
              {questions.map(({ id: answerId, question, answer }) => (
                <details key={answerId}>
                  <summary id={answerId} className="min-h-11 cursor-pointer rounded-sm py-3 font-semibold wrap-anywhere">{question}</summary>
                  <div className="stack-tight">
                    {answer}
                    <div><Link to="." activeOptions={{ includeHash: true }} hash={answerId} className="inline-flex min-h-11 items-center" aria-label={`Link to this answer: ${question}`}>Link to this answer</Link></div>
                  </div>
                </details>
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
