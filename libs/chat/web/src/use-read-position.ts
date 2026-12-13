import { useEffect, useRef, useState } from "react";
import type { MutableRefObject, RefObject } from "react";
import { chatReadPositionSchema } from "@folkstead/contracts/chat";
import type { ChatMessage, ChatPage } from "@folkstead/contracts/chat";
import { api } from "#platform/web";
import { chatUnreadChanged } from "./chat-nav-unread";

/**
 * The member's read position in one thread: the read sequence, which messages are visible enough to count as read, and
 * advancing the position on the server. It does not advance in a linked-message view, while the page is hidden or
 * unfocused, or while an inline form is open in the timeline.
 */
export function useReadPosition({ base, initial, contextMessageId, messages, currentMessages, timeline, mounted, reads }: {
  base: string;
  initial: ChatPage;
  contextMessageId: string | undefined;
  /** The rendered messages; a change observes the new rows. */
  messages: ChatMessage[];
  /** The latest messages, including a merge not yet rendered. */
  currentMessages: () => ChatMessage[];
  timeline: RefObject<HTMLElement>;
  mounted: MutableRefObject<boolean>;
  reads: MutableRefObject<AbortController>;
}) {
  const [readSequence, setReadSequence] = useState(initial.readSequence);
  const visibleSequences = useRef(new Set<number>());
  const readRef = useRef(readSequence);
  const contextRef = useRef(contextMessageId);
  const advanceReadRef = useRef<() => Promise<void>>(() => Promise.resolve());
  readRef.current = readSequence;
  contextRef.current = contextMessageId;

  useEffect(() => {
    readRef.current = Math.max(readRef.current, initial.readSequence);
    setReadSequence((current) => Math.max(current, initial.readSequence));
  }, [initial]);

  /** Raises the read position to a sequence the server reported. */
  function raiseRead(sequence: number) {
    readRef.current = Math.max(readRef.current, sequence);
    setReadSequence(readRef.current);
  }

  async function refreshRead() {
    try {
      const position = await api(base + "/read", chatReadPositionSchema, { signal: reads.current.signal });
      if (mounted.current) raiseRead(position.sequence);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) return;
    }
  }

  async function advanceRead() {
    if (contextRef.current || document.visibilityState === "hidden" || !document.hasFocus() || timeline.current?.querySelector(".chat-inline-form")) return;
    const eligible = new Set(currentMessages().filter((message) => !message.isOwn && !message.removed && !message.notice).map((message) => message.sequence));
    const next = Math.max(readRef.current, ...[...visibleSequences.current].filter((sequence) => eligible.has(sequence)));
    if (next <= readRef.current) return;
    try {
      const position = await api(base + "/read", chatReadPositionSchema, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sequence: next }), signal: reads.current.signal,
      });
      if (mounted.current) raiseRead(position.sequence);
      chatUnreadChanged();
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) return;
    }
  }
  advanceReadRef.current = advanceRead;

  useEffect(() => {
    if (contextMessageId || document.visibilityState === "hidden" || !document.hasFocus()) return;
    const host = timeline.current;
    if (!host || typeof IntersectionObserver === "undefined") return;
    visibleSequences.current.clear();
    const observer = new IntersectionObserver((entries) => {
      const canRead = !contextRef.current && document.visibilityState !== "hidden" && document.hasFocus() && !timeline.current?.querySelector(".chat-inline-form");
      for (const entry of entries) {
        const sequence = Number(entry.target.getAttribute("data-sequence"));
        if (!Number.isFinite(sequence)) continue;
        const usefulVisibleAmount = Math.min(64, entry.boundingClientRect.height * .6);
        if (entry.isIntersecting && entry.intersectionRect.height >= usefulVisibleAmount && canRead) visibleSequences.current.add(sequence);
        else visibleSequences.current.delete(sequence);
      }
      void advanceReadRef.current();
    }, { root: host, threshold: [0, .01, .05, .25, .6] });
    host.querySelectorAll("article[data-sequence]").forEach((node) => observer.observe(node));
    return () => { observer.disconnect(); visibleSequences.current.clear(); };
  }, [base, contextMessageId, messages]);

  return { readSequence, raiseRead, refreshRead, advanceRead };
}
