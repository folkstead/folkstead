import type { MouseEvent } from "react";
import type { ChatFeed } from "../../../../../libs/contracts/src/chat";

export function clientLink(navigate: ((url: string) => void) | undefined) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    if (!navigate || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(event.currentTarget.pathname + event.currentTarget.search);
  };
}

const chatRoot = (slug: string) => "/c/" + encodeURIComponent(slug) + "/chat";

export function feedUrl(slug: string, feed: ChatFeed, message?: string) {
  return chatRoot(slug) + (feed === "announcements" ? "/announcements" : "") + (message ? "?message=" + encodeURIComponent(message) : "");
}

export const messagesUrl = (slug: string) => chatRoot(slug) + "/messages";
export const newMessageUrl = (slug: string) => messagesUrl(slug) + "/new";

export function conversationUrl(slug: string, conversationId: string, message?: string) {
  return messagesUrl(slug) + "/" + encodeURIComponent(conversationId) + (message ? "?message=" + encodeURIComponent(message) : "");
}
