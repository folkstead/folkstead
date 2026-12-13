import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ChangeEvent, ComponentPropsWithoutRef, KeyboardEvent, ReactNode, SyntheticEvent } from "react";
import { everyoneMention, mentionQueryMaxLength, mentionSuggestionsSchema } from "@folkstead/contracts/mention";
import type { MentionSuggestions } from "@folkstead/contracts/mention";
import { api, communityPath } from "#platform/web";

const debounceMs = 150;
// The same openers the server accepts before an "@": a mention starts a word.
const openers = new Set(["(", "[", "{", "\"", "'", "“", "‘", "«"]);

type Token = { start: number; end: number; query: string };
type Option = { key: string; name: string };
type Results = { communityId: string; query: string; items: MentionSuggestions["items"] };

/** The "@query" that ends at the caret: an "@" at the start of a line or after a space or an opening bracket or quote. */
function openToken(value: string, caret: number): Token | null {
  const end = Math.min(caret, value.length);
  if (end === 0) return null;
  const start = value.lastIndexOf("@", end - 1);
  if (start === -1 || start < value.lastIndexOf("\n", end - 1) + 1) return null;
  const before = start === 0 ? "" : value.charAt(start - 1);
  if (before !== "" && !/\s/u.test(before) && !openers.has(before)) return null;
  const query = value.slice(start + 1, end);
  return query.length > mentionQueryMaxLength ? null : { start, end, query };
}

export type MentionInputProps = Pick<ComponentPropsWithoutRef<"textarea">,
  "onChange" | "onSelect" | "onFocus" | "onBlur" | "onKeyDown" | "aria-autocomplete" | "aria-controls" | "aria-activedescendant">;

/**
 * Mention suggestions for one text field: while the caret follows an open "@query", asks the community for matching
 * members (debounced, newest answer wins) and offers them in a listbox under the field's combobox attributes.
 * The owner also gets Everyone where `everyone` is set. Arrow keys move, Enter or Tab inserts "@Name ", Escape closes
 * only the list, and `handleKeyDown` reports whether it used the key so a caller can skip its own Enter handling.
 *
 * Put `inputProps` on the field and render `list` in an element that is `position: relative` (the `.mention-field`
 * wrapper, or the Chat composer). With `enabled` false nothing is asked or shown.
 */
export function useMentionSuggestions({ communityId, everyone, enabled, value, maxLength, onValueChange }: {
  communityId: string;
  /** Offer the Everyone option first (the owner, in Community Chat and Announcements). */
  everyone: boolean;
  enabled: boolean;
  value: string;
  maxLength: number;
  onValueChange: (value: string) => void;
}): { inputProps: MentionInputProps; handleKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean; list: ReactNode } {
  const listId = useId();
  const field = useRef<HTMLTextAreaElement | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const pendingCaret = useRef<number | null>(null);
  const [caret, setCaret] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const [results, setResults] = useState<Results>();

  const token = enabled && focused && caret !== null ? openToken(value, caret) : null;
  const tokenKey = token ? token.start + ":" + token.query : null;
  const query = token && tokenKey !== dismissed ? token.query : undefined;

  useEffect(() => {
    if (query === undefined) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api(communityPath(communityId) + "/mention-suggestions?" + new URLSearchParams({ q: query }).toString(), mentionSuggestionsSchema, { signal: controller.signal })
        .then(({ items }) => { if (!controller.signal.aborted) setResults({ communityId, query, items }); })
        // A failed lookup only leaves the list closed; typing carries on.
        .catch(() => undefined);
    }, debounceMs);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [communityId, query]);

  // While a newer answer is on its way, keep the members from the last one that still fit what is typed.
  const lowered = query?.toLowerCase() ?? "";
  const members = query === undefined || results?.communityId !== communityId ? []
    : results.query === query ? results.items : results.items.filter(({ displayName }) => displayName.toLowerCase().includes(lowered));
  const options: Option[] = query === undefined ? [] : [
    ...(everyone && everyoneMention.startsWith(lowered) ? [{ key: everyoneMention, name: "Everyone" }] : []),
    ...members.map(({ id, displayName }) => ({ key: id, name: displayName })),
  ];
  const open = options.length > 0;
  const index = Math.min(active, Math.max(options.length - 1, 0));
  const optionId = (position: number) => listId + "-option-" + position;

  useLayoutEffect(() => {
    const at = pendingCaret.current;
    const input = field.current;
    if (at === null || !input || input.value !== value) return;
    pendingCaret.current = null;
    input.setSelectionRange(at, at);
  });

  useLayoutEffect(() => {
    const row = list.current?.children.item(index);
    if (!list.current || !(row instanceof HTMLElement)) return;
    if (row.offsetTop < list.current.scrollTop) list.current.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > list.current.scrollTop + list.current.clientHeight) list.current.scrollTop = row.offsetTop + row.offsetHeight - list.current.clientHeight;
  }, [index, open]);

  function choose(option: Option | undefined) {
    if (!token || !option) return;
    const inserted = "@" + (option.key === everyoneMention ? everyoneMention : option.name) + " ";
    const next = value.slice(0, token.start) + inserted + value.slice(token.end);
    // The field's limit stops typing, not insertion, so an insertion that would pass it is left out.
    if (next.length > maxLength) {
      setDismissed(tokenKey);
      return;
    }
    const at = token.start + inserted.length;
    pendingCaret.current = at;
    // The trailing space keeps the inserted name from reading as a new token until the next character changes it.
    setDismissed(token.start + ":" + inserted.slice(1));
    setCaret(at);
    setActive(0);
    onValueChange(next);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    field.current = event.currentTarget;
    if (!open || event.nativeEvent.isComposing || event.ctrlKey || event.altKey || event.metaKey) return false;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive((options.length + index + (event.key === "ArrowDown" ? 1 : -1)) % options.length);
      return true;
    }
    if ((event.key === "Enter" && !event.shiftKey) || (event.key === "Tab" && !event.shiftKey)) {
      event.preventDefault();
      choose(options[index]);
      return true;
    }
    if (event.key === "Escape") {
      // Only the list closes: an open edit, reply, or dialog stays as it is.
      event.preventDefault();
      event.stopPropagation();
      setDismissed(tokenKey);
      return true;
    }
    return false;
  }

  function track(event: SyntheticEvent<HTMLTextAreaElement>) {
    field.current = event.currentTarget;
    setCaret(event.currentTarget.selectionStart);
  }

  const autocomplete = "list" as const;
  const inputProps: MentionInputProps = {
    onChange: (event: ChangeEvent<HTMLTextAreaElement>) => {
      track(event);
      setActive(0);
      onValueChange(event.currentTarget.value);
    },
    onSelect: track,
    onFocus: (event) => { setFocused(true); track(event); },
    onBlur: () => setFocused(false),
    onKeyDown: (event) => { handleKeyDown(event); },
    ...(enabled ? { "aria-autocomplete": autocomplete } : {}),
    ...(open ? { "aria-controls": listId, "aria-activedescendant": optionId(index) } : {}),
  };

  return {
    inputProps,
    handleKeyDown,
    list: open && <ul className="mention-list" role="listbox" id={listId} aria-label="Mention suggestions" ref={list}>
      {options.map((option, position) => <li key={option.key} id={optionId(position)} role="option" className="mention-option"
        aria-selected={position === index}
        // Keep the caret in the field: the click then inserts.
        onMouseDown={(event) => event.preventDefault()} onClick={() => choose(option)}>
        <span>{option.name}</span>
      </li>)}
    </ul>,
  };
}
