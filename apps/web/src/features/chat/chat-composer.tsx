import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { chatPhotoHourlyLimit, chatPhotoMaxBytes, chatQuoteExcerptLength } from "@folkstead/contracts/chat";
import type { ChatMessage } from "@folkstead/contracts/chat";
import type { Community } from "@folkstead/contracts/community";
import { Button, InlineError, Textarea } from "@folkstead/ui/controls";
import { ApiError } from "#platform/web";
import { messageExcerpt } from "@folkstead/contracts/message-markdown";
import { clientLink } from "./chat-links";
import { useMentionSuggestions } from "./mention-suggestions";
import { attachmentId, attachmentTitle, chatAttachment, chatDraft, chatIncoming, chatReply, releaseAttachment, sameAttachment, saveChatAttachment, saveChatDraft, saveChatIncoming, saveChatReply, takeChatAttachment } from "./draft-store";
import type { ChatDraftAttachment, ChatDraftPhoto, chatOutbound } from "./draft-store";
import { ChatAttachmentCard } from "./chat-message-row";
import { attachmentQuote } from "./thread-messages";
import type { ThreadSource } from "./chat";

const photoTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const photoTooLarge = "This photo is too large. Choose one under 8 MB.";
const notAPhoto = "This file is not a photo. Choose a JPEG, PNG, or WebP image.";

/** What to tell the member when the server refuses their photo; undefined when retrying could still help. */
export function photoRefusal(error: unknown) {
  if (!(error instanceof ApiError)) return undefined;
  if (error.status === 413 || error.code === "CHAT_PHOTO_TOO_LARGE") return photoTooLarge;
  if (error.status === 429) return `You can send ${chatPhotoHourlyLimit} photos an hour. Try again later.`;
  if (error.code === "INVALID_CHAT_PHOTO") return "We couldn’t use this photo. Choose a JPEG, PNG, or WebP image.";
  if (error.code === "CHAT_PHOTOS_DISABLED") return "Photos are turned off in this community.";
  if (error.code === "CHAT_PHOTO_NOT_FOUND") return "We couldn’t send this photo. Add it again.";
  return undefined;
}

function kindLabel(attachment: ChatDraftAttachment) {
  return attachment.kind === "meetup" ? "Meetup" : attachment.kind === "thread" ? "Discussion" : "Photo";
}

function attachedAnnouncement(attachment: ChatDraftAttachment) {
  return attachment.kind === "photo" ? "Photo attached." : kindLabel(attachment) + " attached: " + attachmentTitle(attachment) + ".";
}

// Touch keyboards have no Shift, so Enter stays a line break there and only the Send button sends.
const touchKeyboardQuery = "(hover: none), (pointer: coarse)";
const isTouchKeyboard = () => typeof window.matchMedia === "function" && window.matchMedia(touchKeyboardQuery).matches;

/** The composer's draft, reply, attachment, and photo state, kept in the draft store under one thread's key. */
export function useComposerDraft(key: string, options: { communityId: string; sharing: boolean; contextMessageId: string | undefined; photosEnabled: boolean; busy: boolean }) {
  const { communityId, sharing, contextMessageId } = options;
  const [draft, setDraft] = useState(() => chatDraft(key));
  const [attachment, setAttachment] = useState(() => chatAttachment(key));
  const [incoming, setIncoming] = useState(() => chatAttachment(key) ? chatIncoming(key) : undefined);
  const [announcement, setAnnouncementText] = useState("");
  // A repeated message gets an invisible suffix so assistive technology announces it again.
  const setAnnouncement = (text: string) => setAnnouncementText((previous) => previous === text ? text + "\u200b" : text);
  const [reply, setReplyState] = useState<ChatMessage | undefined>(() => chatReply(key));
  const [menuOpen, setMenuOpen] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [photosOff, setPhotosOff] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const actionsWrap = useRef<HTMLDivElement>(null);
  const actionsButton = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  useEffect(() => {
    if (menuOpen) actionsWrap.current?.querySelector<HTMLElement>(".chat-composer-menu a, .chat-composer-menu button")?.focus();
  }, [menuOpen]);
  const composerId = useId();
  const choice = useRef<HTMLDivElement>(null);
  const focusChoice = useRef(false);
  saveChatDraft(key, draft);
  function setReply(value: ChatMessage | undefined) {
    saveChatReply(key, value);
    setReplyState(value);
  }
  function attach(value: ChatDraftAttachment | undefined) {
    saveChatAttachment(key, value);
    setAttachment(value);
  }
  function decide(next: ChatDraftAttachment | undefined) {
    saveChatIncoming(key, undefined);
    setIncoming(undefined);
    if (next) attach(next);
    const kept = next ?? attachment;
    releaseAttachment(next ? attachment : incoming);
    if (kept) setAnnouncement(attachedAnnouncement(kept));
    document.getElementById(composerId)?.focus();
  }
  function removeAttachment() {
    releaseAttachment(attachment);
    setPhotoError("");
    attach(undefined);
    setAnnouncement(attachment?.kind === "photo" ? "Photo removed." : "Attachment removed.");
    document.getElementById(composerId)?.focus();
  }
  const photosAllowed = options.photosEnabled && !photosOff;
  function addPhoto(file: File | undefined) {
    if (!file || !photosAllowed || options.busy) return;
    if (!photoTypes.has(file.type)) return setPhotoError(notAPhoto);
    if (file.size > chatPhotoMaxBytes) return setPhotoError(photoTooLarge);
    setPhotoError("");
    const photo: ChatDraftPhoto = {
      kind: "photo", file, uploadKey: crypto.randomUUID(),
      previewUrl: typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : undefined,
    };
    if (attachment && attachment.kind !== "photo") {
      releaseAttachment(incoming);
      saveChatIncoming(key, photo);
      setIncoming(photo);
      setAnnouncement("A message can have one attachment. Choose which to keep.");
      focusChoice.current = true;
      return;
    }
    releaseAttachment(attachment);
    attach(photo);
    setAnnouncement(attachedAnnouncement(photo));
    document.getElementById(composerId)?.focus();
  }
  useEffect(() => {
    if (!sharing || contextMessageId) return;
    const arrived = takeChatAttachment(communityId);
    if (!arrived) return;
    const current = chatAttachment(key);
    if (!current || sameAttachment(current, arrived)) {
      saveChatAttachment(key, arrived);
      saveChatIncoming(key, undefined);
      setAttachment(arrived);
      setIncoming(undefined);
      setAnnouncement(attachedAnnouncement(arrived));
      document.getElementById(composerId)?.focus();
    } else {
      saveChatIncoming(key, arrived);
      setIncoming(arrived);
      setAnnouncement("A message can have one attachment. Choose which to keep.");
      focusChoice.current = true;
    }
  }, [communityId, composerId, contextMessageId, sharing, key]);
  useEffect(() => {
    if (!focusChoice.current || !incoming) return;
    focusChoice.current = false;
    choice.current?.focus();
  }, [incoming]);
  return {
    draft, setDraft, reply, setReply, setReplyState, attachment, attach, incoming, decide, removeAttachment, addPhoto,
    photosAllowed, photoError, setPhotoError, setPhotosOff, announcement, setAnnouncement, composerId, choice, fileInput,
    menuOpen, setMenuOpen, actionsWrap, actionsButton, menuId,
  };
}

export type ComposerDraft = ReturnType<typeof useComposerDraft>;

/** The message form: reply quote, attachment, photo and share actions, text, and Send. */
export function ChatComposer({ composer, community, source, replySource, outbound, navigate, onSubmit }: {
  composer: ComposerDraft;
  community: Community;
  source: ThreadSource;
  replySource: ChatMessage | undefined;
  outbound: ReturnType<typeof chatOutbound>;
  navigate: ((url: string) => void) | undefined;
  onSubmit: (event: FormEvent) => void;
}) {
  const { draft, attachment, incoming, announcement, photoError, photosAllowed, addPhoto, composerId, choice, fileInput, menuOpen, setMenuOpen, actionsWrap, actionsButton, menuId } = composer;
  const cardId = useId();
  const promptId = useId();
  const hintId = useId();
  const [touchKeyboard] = useState(isTouchKeyboard);
  const canSend = !((!draft.trim() && !attachment) || !!incoming || !!outbound);
  // Mentions belong to the shared feeds; a direct conversation has none. Only the owner may mention everyone.
  const mention = useMentionSuggestions({
    communityId: community.id, everyone: community.membership.role === "owner", enabled: source.kind === "feed",
    value: draft, maxLength: 2_000, onValueChange: composer.setDraft,
  });
  return <form className="chat-composer" data-release-editing={Boolean(draft || attachment || incoming || outbound) || undefined} onSubmit={(event) => void onSubmit(event)}
    onDragOver={(event) => { if (photosAllowed && event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
    onDrop={(event) => {
      if (!photosAllowed) return;
      event.preventDefault();
      addPhoto(Array.from(event.dataTransfer.files).find((file) => file.type.startsWith("image/")) ?? event.dataTransfer.files[0]);
    }}>
    {replySource && <div className="chat-replying"><p className="hint">Replying to {replySource.author?.displayName ?? "Former member"}: {replySource.removed ? "Original message unavailable" : replySource.body === null ? attachmentQuote(replySource) : messageExcerpt(replySource.body, chatQuoteExcerptLength)}</p><Button type="button" variant="quiet" onClick={() => composer.setReply(undefined)}>Cancel reply</Button></div>}
    {attachment && incoming && <div className="chat-attachment-choice" role="group" aria-labelledby={promptId} tabIndex={-1} ref={choice}>
      <p id={promptId}>A message can have one attachment. Choose which to keep.</p>
      <ul className="stack-tight">
        {[attachment, incoming].map((option) => <li key={option.kind + attachmentId(option)}>
          <Button type="button" variant="secondary" className="chat-choice" onClick={() => composer.decide(option === incoming ? incoming : undefined)}>
            <span className="chat-choice-action">{option.kind === "meetup" ? "Keep Meetup" : option.kind === "thread" ? "Keep discussion" : "Keep photo"}</span>{" "}
            <span className="chat-choice-title">{attachmentTitle(option)}</span>
          </Button>
        </li>)}
      </ul>
    </div>}
    {attachment?.kind === "photo" && !incoming && <div className="chat-photo-draft">
      <span className="chat-photo-thumb">{attachment.previewUrl && <img src={attachment.previewUrl} alt="" />}</span>
      <span className="chat-photo-draft-info" id={cardId}><span className="chat-card-kind">Photo</span>Ready to send</span>
      <Button type="button" variant="quiet" onClick={composer.removeAttachment}>Remove photo</Button>
    </div>}
    {attachment && attachment.kind !== "photo" && !incoming && <div className="chat-attachment">
      <ChatAttachmentCard id={cardId} attachment={attachment} slug={community.slug} navigate={navigate} />
      <Button type="button" variant="quiet" onClick={composer.removeAttachment}>Remove attachment</Button></div>}
    <InlineError>{photoError}</InlineError>
    {source.sharing && <div className="chat-composer-actions" ref={actionsWrap}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false); }}
      onKeyDown={(event) => { if (event.key === "Escape" && menuOpen) { event.preventDefault(); setMenuOpen(false); actionsButton.current?.focus(); } }}>
      <Button type="button" variant="quiet" className="chat-composer-icon" ref={actionsButton} aria-label="Chat actions" title="Chat actions" aria-expanded={menuOpen} aria-controls={menuOpen ? menuId : undefined}
        onClick={() => setMenuOpen((open) => !open)}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14" /></svg>
      </Button>
      {menuOpen && <div className="chat-composer-menu" id={menuId}>
        {photosAllowed && <button type="button" onClick={() => { setMenuOpen(false); fileInput.current?.click(); }}>Add a photo</button>}
        <a href={`/c/${encodeURIComponent(community.slug)}/meetups`} onClick={(event) => { setMenuOpen(false); clientLink(navigate)(event); }}>Share a Meetup</a>
        <a href={`/c/${encodeURIComponent(community.slug)}/conversations`} onClick={(event) => { setMenuOpen(false); clientLink(navigate)(event); }}>Share a Discussion</a>
      </div>}
    </div>}
    {photosAllowed && <input ref={fileInput} type="file" accept="image/*" hidden tabIndex={-1} onChange={(event) => {
      addPhoto(event.currentTarget.files?.[0]);
      event.currentTarget.value = "";
    }} />}
    <Textarea className="chat-composer-input" aria-label={attachment ? "Message (optional)" : "Message"} id={composerId} name="message" placeholder={attachment?.kind === "photo" ? "Add a caption (optional)" : source.placeholder} value={draft} {...mention.inputProps}
      onPaste={(event) => {
        const pasted = photosAllowed ? Array.from(event.clipboardData.files).find((file) => file.type.startsWith("image/")) : undefined;
        if (!pasted) return;
        event.preventDefault();
        addPhoto(pasted);
      }} maxLength={2_000} required={!attachment} aria-describedby={attachment && !incoming ? cardId + " " + hintId : hintId}
      onKeyDown={(event) => {
        if (mention.handleKeyDown(event)) return;
        if (event.key !== "Enter" || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
        if (event.nativeEvent.isComposing || event.keyCode === 229 || isTouchKeyboard()) return;
        event.preventDefault();
        if (canSend) event.currentTarget.form?.requestSubmit();
      }} />
    {mention.list}
    <p className="sr-only" id={hintId}>{touchKeyboard ? "Enter adds a line break. Use the Send button to send." : "Enter sends. Shift+Enter adds a line break."}</p>
    <Button type="submit" className="chat-composer-icon chat-composer-send" aria-label="Send" title="Send" disabled={!canSend} aria-describedby={incoming ? promptId : undefined}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true" focusable="false"><path d="M3.4 20.4 21 12 3.4 3.6 3.3 10.1 15 12 3.3 13.9z" /></svg>
    </Button>
    <p className="sr-only" role="status">{announcement}</p>
  </form>;
}
