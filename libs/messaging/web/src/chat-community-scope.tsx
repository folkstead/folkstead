import { useLayoutEffect, useState } from "react";
import type { ReactNode } from "react";
import { enterChatCommunity, isActiveChatCommunity } from "./draft-store";

/** Commits the scope before descendants read drafts or subscribe to Chat. */
export function ChatCommunityScope({ communityId, children }: { communityId: string; children: ReactNode }) {
  const [entered, setEntered] = useState(() => isActiveChatCommunity(communityId) ? communityId : undefined);
  useLayoutEffect(() => {
    enterChatCommunity(communityId);
    setEntered(communityId);
  }, [communityId]);
  return entered === communityId ? children : null;
}
