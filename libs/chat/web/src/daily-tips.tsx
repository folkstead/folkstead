import type { Community } from "@folkstead/contracts/community";
import { Button, PageHeader } from "@folkstead/ui/controls";
import { MessageText } from "#messaging/web";
import { clientLink, feedUrl } from "./chat-links";
import "./daily-tips.css";

type Navigate = ((url: string) => void) | undefined;

export function DailyTipCard({ id, text, slug, navigate }: { id: string; text: string; slug: string; navigate: Navigate }) {
  return <article className="chat-scheduled-card daily-tip-card" aria-label="Daily Tip" id={"message-" + id}>
    <strong>Daily Tip</strong>
    <MessageText body={text} />
    <a href={feedUrl(slug, "community") + "/daily-tips"} onClick={clientLink(navigate)}>Show all</a>
  </article>;
}

export function DailyTipsPage({ community, tips, navigate }: { community: Community; tips: string[]; navigate: Navigate }) {
  return <>
    <PageHeader eyebrow={community.name} title="Daily Tips" actions={<Button variant="secondary" asChild>
      <a href={feedUrl(community.slug, "community")} onClick={clientLink(navigate)}>Back to Community Chat</a>
    </Button>} />
    <ol className="panel daily-tip-list">
      {tips.map((tip, index) => <li key={index}><MessageText body={tip} /></li>)}
    </ol>
  </>;
}
