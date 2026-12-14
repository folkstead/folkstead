import { useEffect, useState } from "react";
import { z } from "zod";
import { Button, InlineError, PageHeader } from "@folkstead/ui/controls";
import { api, useAction } from "#platform/web";


const inboxSchema = z.object({
  messages: z.array(z.object({ to: z.string(), subject: z.string(), text: z.string() })),
});
type Mail = z.infer<typeof inboxSchema>["messages"][number];

function linksIn(text: string) {
  return (text.match(/https?:\/\/[^\s<>"]+/g) ?? []).flatMap((value) => {
    const parsed = URL.parse(value);
    if (!parsed || !/^\/(?:invitations\/|api\/auth\/(?:verify-email|reset-password)(?:\/|$)|account\/sign-in$)/.test(parsed.pathname)) return [];
    if (parsed.origin === location.origin) return [value];
    if (parsed.hostname === "127.0.0.1" && parsed.port === location.port
      && (location.hostname === "localhost" || location.hostname.endsWith(".ts.net"))) {
      return [location.origin + parsed.pathname + parsed.search + parsed.hash];
    }
    return [];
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
        <PageHeader title="Local Test Inbox">Open the email sent to the address you used in this test.</PageHeader>
        <Button variant="secondary" disabled={pending} onClick={() => void refresh()}>Refresh inbox</Button>
      </div>
      <InlineError>{status.message}</InlineError>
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
