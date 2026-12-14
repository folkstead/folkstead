import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { PageHeader } from "@folkstead/ui/controls";
import { helpTopics } from "./help-content";

export function HelpPage({ communityName }: { communityName?: string }) {
  const { hash, pathname } = useRouterState({ select: (state) => state.location });
  const content = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const target = document.getElementById(hash);
    if (!target || !content.current?.contains(target)) return;
    const question = target.closest("details");
    if (question) question.open = true;
    target.focus({ preventScroll: true });
    target.scrollIntoView();
  }, [hash, pathname]);

  return (
    <>
      <PageHeader title="Help" eyebrow={communityName}>
        Each community chooses which features to use. On a phone, look under <strong>More</strong> for pages that aren’t in the bottom bar.
      </PageHeader>
      <div className="stack max-w-prose" ref={content}>
        <nav aria-label="Help topics">
          <ul className="flex flex-wrap gap-x-4">
            {helpTopics.map(({ id, title }) => (
              <li key={id}><Link to="." activeOptions={{ includeHash: true }} hash={id} className="inline-flex min-h-11 items-center">{title}</Link></li>
            ))}
          </ul>
        </nav>
        {helpTopics.map(({ id, title, questions }) => (
          <section className="panel" key={id} aria-labelledby={id}>
            <h2 id={id} tabIndex={-1}>{title}</h2>
            <div className="divide-y divide-border">
              {questions.map(({ id: answerId, question, answer }) => (
                <details key={answerId}>
                  <summary id={answerId} className="min-h-11 cursor-pointer rounded-sm py-3 font-semibold">{question}</summary>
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
