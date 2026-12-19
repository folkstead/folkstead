import { replyPageSchema, threadDetailSchema } from "#discussions/contracts";
import { api, communityPath } from "#platform/web";

export function threadsPath(communityId: string) {
  return communityPath(communityId) + "/threads";
}

export function threadPath(communityId: string, threadId: string) {
  return threadsPath(communityId) + "/" + encodeURIComponent(threadId);
}

/** A topic and the first page of its replies. */
export async function readThread(communityId: string, threadId: string, signal: AbortSignal) {
  const path = threadPath(communityId, threadId);
  const [topic, replies] = await Promise.all([
    api(path, threadDetailSchema, { signal }),
    api(path + "/replies", replyPageSchema, { signal }),
  ]);
  return { topic, replies };
}
export type OpenThread = Awaited<ReturnType<typeof readThread>>;
