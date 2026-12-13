import { describe, expect, it } from "vitest";
import type { ChatShareable } from "./chat-shareables.js";
import { CHAT_SHAREABLES, chatShareable, chatShareablesFrom, quietChatShareables } from "./chat-shareables.js";

const thread: ChatShareable<"thread"> = { kind: "thread", requireShareable: () => undefined, shared: () => null };
const meetup: ChatShareable<"meetup"> = { kind: "meetup", requireShareable: () => undefined, shared: () => null };

describe("chatShareable", () => {
  it("finds the implementer of a kind and nothing for a kind without one", () => {
    expect(chatShareable([thread, meetup], "meetup")).toBe(meetup);
    expect(chatShareable([thread], "thread")).toBe(thread);
    expect(chatShareable([thread], "meetup")).toBeUndefined();
    expect(chatShareable([], "thread")).toBeUndefined();
  });
});

describe("quietChatShareables", () => {
  it("provides an empty list", () => {
    const { providers, exports } = quietChatShareables();
    expect(providers).toEqual([{ provide: CHAT_SHAREABLES, useValue: [] }]);
    expect(exports).toEqual([CHAT_SHAREABLES]);
  });
});

describe("chatShareablesFrom", () => {
  it("collects the given implementers into the list, from the modules that export them", () => {
    class Implementer implements ChatShareable<"thread"> {
      readonly kind = "thread";
      requireShareable() { /* reads nothing */ }
      shared() { return null; }
    }
    const [provider] = chatShareablesFrom([], [Implementer]).providers ?? [];
    expect(provider).toMatchObject({ provide: CHAT_SHAREABLES, inject: [Implementer] });
    expect(provider).toHaveProperty("useFactory");
  });
});
