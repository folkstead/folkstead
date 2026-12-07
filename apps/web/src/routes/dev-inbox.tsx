import { useEffect, useState } from "react";
import { z } from "zod";
import { Button } from "../../../../libs/ui/src/controls";
import { api } from "../api";
import { useAction } from "../state";
import { Intro } from "./communities";

const inboxSchema = z.object({
  messages: z.array(z.object({ to: z.string(), subject: z.string(), text: z.string() })),
});
type Mail = z.infer<typeof inboxSchema>["messages"][number];

function linksIn(text: string) {
  return (text.match(/https?:\/\/[^\s<>"]+/g) ?? []).filter((value) => {
    const parsed = URL.parse(value);
    return parsed?.origin === location.origin && /^\/(?:invitations\/|api\/auth\/(?:verify-email|reset-password)(?:\/|$))/.test(parsed.pathname);
  });
}

export function DevInboxPage() {
  const [messages, setMessages] = useState<Mail[]>([]);
  const { pending, status, run } = useAction();

  function refresh() {
    return run(async () => {
      const { messages: current } = await api("/api/dev/inbox", inboxSchema);
      setMessages(current);
    }, "We couldn't load the local test inbox. Please try again.");
  }

  useEffect(() => { void refresh(); }, []);

  return (
    <>
      <div className="row spread">
        <Intro title="Local test inbox">Open the email sent to the address you used in this test.</Intro>
        <Button variant="secondary" disabled={pending} onClick={() => void refresh()}>Refresh inbox</Button>
      </div>
      {status.message && <p className="error" role="alert">{status.message}</p>}
      <section className="stack" aria-busy={pending}>
        {messages.length ? [...messages].reverse().map((message, index) => (
          <article className="panel form-stack" key={index}>
            <h2>{message.subject}</h2>
            <p className="hint">To {message.to}</p>
            <p className="reading-text">{message.text}</p>
            {linksIn(message.text).map((url) => <div key={url}><Button asChild>
              <a href={url} rel="noreferrer">Open email link</a>
            </Button></div>)}
          </article>
        )) : <p className="empty">No test emails yet.</p>}
      </section>
    </>
  );
}
