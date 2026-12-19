import { expect } from "vitest";
import { communityLiveEventSchema } from "#contracts/community-live";
import type { CommunityLiveEvent, CommunityLiveTopic } from "#contracts/community-live";
import type { DirectFixture, DirectName } from "./direct-messages.js";

export const connected: CommunityLiveEvent = { topic: null };
/** Long enough for a wakeup that should not come to have come. */
export const quiet = 300;

export const eventsPath = (communityId: string) => `/api/communities/${communityId}/events`;

/** Reads whole events, keeping one read in flight across timeouts so nothing is lost. */
export function reading(response: Response) {
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toContain("text/event-stream");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Expected an SSE body");
  const decoder = new TextDecoder();
  let buffer = "";
  let received = "";
  let pending: Promise<ReadableStreamReadResult<Uint8Array>> | undefined;
  return {
    get received() { return received; },
    async next(timeout = 2_000): Promise<CommunityLiveEvent | "closed" | "timeout"> {
      for (;;) {
        const boundary = buffer.indexOf("\n\n");
        if (boundary >= 0) {
          const raw = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const data = raw.split("\n").find((line) => line.startsWith("data: "));
          if (!raw.startsWith("event: wakeup") || !data) continue;
          return communityLiveEventSchema.parse(JSON.parse(data.slice("data: ".length)));
        }
        pending ??= reader.read();
        const result = await Promise.race([pending, new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), timeout))]);
        if (result === "timeout") return "timeout";
        pending = undefined;
        if (result.done) return "closed";
        const text = decoder.decode(result.value, { stream: true });
        received += text;
        buffer += text;
      }
    },
    cancel: () => reader.cancel().catch(() => undefined),
  };
}

export type LiveStream = ReturnType<typeof reading>;

/** Expects these topics next, in this order. */
export async function hears(stream: LiveStream, topics: readonly CommunityLiveTopic[], context?: string) {
  for (const topic of topics) expect(await stream.next(), context).toEqual({ topic });
}

/** Opens streams for members of one community, and closes them when the test is done. */
export async function listening<Name extends DirectName>(f: DirectFixture, names: readonly Name[], test: (stream: (name: Name) => LiveStream) => Promise<void>, communityId = f.communityId) {
  const streams = new Map<Name, LiveStream>();
  try {
    for (const name of names) {
      const stream = reading(await f.app.request(eventsPath(communityId), { cookie: f.cookies[name] }));
      streams.set(name, stream);
      expect(await stream.next()).toEqual(connected);
    }
    await test((name) => {
      const stream = streams.get(name);
      if (!stream) throw new Error("No stream for " + name);
      return stream;
    });
  } finally {
    await Promise.all([...streams.values()].map((stream) => stream.cancel()));
  }
}
