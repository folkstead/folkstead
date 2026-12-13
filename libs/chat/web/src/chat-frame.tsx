import { useEffect } from "react";
import type { Community } from "@folkstead/contracts/community";
import { chatArrivalSchema } from "@folkstead/contracts/chat";
import { communityPath, openEventStream } from "#platform/web";
import type { AreaFrame, UnreadWatcherProps } from "#platform/web";
import { useChatNavUnread } from "./chat-nav-unread";
import { listenForChatSoundUnlock, playChatSound } from "./chat-sounds";

/*
 * What the community frame runs for Chat while it is on: the count on the Chat tab and the arrival sound. The frame
 * downloads this module only for a community with Chat on.
 */

/** Plays the arrival tone for this community while its pages are open. Switching or leaving closes the stream. */
export function useChatSounds(communityId: string) {
  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    listenForChatSoundUnlock();
    const events = openEventStream(communityPath(communityId) + "/chat-arrivals");
    events.addEventListener("wakeup", (event) => {
      if (!(event instanceof MessageEvent) || typeof event.data !== "string") return;
      try {
        const arrival = chatArrivalSchema.safeParse(JSON.parse(event.data));
        if (arrival.success && arrival.data.messageId) playChatSound();
      } catch {
        // An unreadable event is not an arrival.
      }
    });
    return () => events.close();
  }, [communityId]);
}

function ChatUnread({ communityId, pathname, onCount }: UnreadWatcherProps) {
  const count = useChatNavUnread(communityId, pathname);
  useEffect(() => {
    onCount(count);
  }, [count, onCount]);
  useEffect(() => () => {
    onCount(0);
  }, [onCount]);
  return null;
}

function ChatWork({ community }: { community: Community }) {
  useChatSounds(community.id);
  return null;
}

export const frame: AreaFrame = { Unread: ChatUnread, Work: ChatWork };
