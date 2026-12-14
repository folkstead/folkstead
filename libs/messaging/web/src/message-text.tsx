import type { ReactNode } from "react";
import Markdown from "react-markdown";
import type { Components } from "react-markdown";
import remarkBreaks from "remark-breaks";
import type { MessageMention } from "@folkstead/contracts/mention";
import { remarkMessageMarkdown, remarkMessageMentions } from "@folkstead/contracts/message-markdown";

const allowedElements = ["p", "br", "strong", "em", "del", "code", "pre", "blockquote", "ul", "ol", "li", "a", "hr", "h1", "h2", "h3", "h4", "h5", "h6", "img"];
const plainPlugins = [remarkMessageMarkdown, remarkBreaks];
const noMentions: readonly MessageMention[] = [];
const safeAddress = /^(?:https?:|mailto:)/iu;
const meetupAddress = /^\/c\/[a-z0-9]+(?:-[a-z0-9]+)*\/meetups\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;

// Allow web and mail addresses and the local Meetup detail route used by imported shares.
function messageUrl(url: string, attribute: string) {
  const trimmed = url.trim();
  return safeAddress.test(trimmed) || (attribute === "href" && meetupAddress.test(trimmed)) ? trimmed : "";
}

function MessageLink({ href, children }: { href: string | undefined; children: ReactNode }) {
  if (!href) return <>{children}</>;
  return <a href={href} target="_blank" rel="noopener noreferrer nofollow">{children}</a>;
}

function heading({ children }: { children?: ReactNode }) {
  return <p><strong>{children}</strong></p>;
}

const components: Components = {
  a: ({ href, children }) => <MessageLink href={href}>{children}</MessageLink>,
  // Remote images are never fetched; the address is offered as a link instead.
  img: ({ src, alt }) => {
    const label = alt || src;
    return typeof src === "string" && src ? <MessageLink href={src}>{label}</MessageLink> : <>{alt}</>;
  },
  h1: heading, h2: heading, h3: heading, h4: heading, h5: heading, h6: heading,
};

/** Renders a message body. `mentions` are the saved spans, shown as the mentioned member's current name. */
export function MessageText({ body, mentions = noMentions }: { body: string; mentions?: readonly MessageMention[] | undefined }) {
  return <div className="message-text">
    <Markdown remarkPlugins={mentions.length ? [remarkMessageMarkdown, [remarkMessageMentions, mentions], remarkBreaks] : plainPlugins} skipHtml allowedElements={allowedElements} urlTransform={messageUrl} components={components}>{body}</Markdown>
  </div>;
}
