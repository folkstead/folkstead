import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { chatQuoteExcerptLength } from "@folkstead/contracts/chat";
import type { ChatMessage } from "@folkstead/contracts/chat";
import type { CreateChatPoll } from "@folkstead/contracts/chat-poll";
import { areaOn } from "@folkstead/contracts/areas";
import { canAdminister } from "@folkstead/contracts/community";
import type { Community } from "@folkstead/contracts/community";
import { Button, InlineError, Textarea } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { shareRoomFromBottom } from "@folkstead/ui/measured-height";
import { messageExcerpt } from "@folkstead/contracts/message-markdown";
import { clientLink } from "./chat-links";
import { attachmentId, attachmentTitle, PhotoDraftCard, photoFileProblem, pickedImage, chatAttachment, chatDraft, chatIncoming, chatReply, releaseAttachment, sameAttachment, saveChatAttachment, saveChatDraft, saveChatIncoming, saveChatReply, takeChatAttachment, useMentionSuggestions } from "#messaging/web";
import type { ChatDraftAttachment, ChatDraftPhoto, chatOutbound } from "#messaging/web";
import { ChatAttachmentCard } from "./chat-message-row";
import { attachmentQuote } from "./thread-messages";
import type { ThreadSource } from "./chat";
import { CreatePollDialog } from "./chat-poll";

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
  // The owner can turn photos off while the member writes; a refusal that says so hides Add a photo until the page reloads.
  const [photosOff, setPhotosOff] = useState(false);
  const photosAllowed = options.photosEnabled && !photosOff;
  function addPhoto(file: File | undefined) {
    if (!file || !photosAllowed || options.busy) return;
    const problem = photoFileProblem(file);
    if (problem) return setPhotoError(problem);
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
    photosAllowed, turnPhotosOff: () => setPhotosOff(true), photoError, setPhotoError, announcement, setAnnouncement, composerId, choice, fileInput,
    menuOpen, setMenuOpen, actionsWrap, actionsButton, menuId,
  };
}

export type ComposerDraft = ReturnType<typeof useComposerDraft>;

/** The message form: reply quote, attachment, photo and share actions, text, and Send. */
export function ChatComposer({ composer, community, source, replySource, outbound, navigate, onSubmit, onCreatePoll }: {
  composer: ComposerDraft;
  community: Community;
  source: ThreadSource;
  replySource: ChatMessage | undefined;
  outbound: ReturnType<typeof chatOutbound>;
  navigate: ((url: string) => void) | undefined;
  onSubmit: (event: FormEvent) => void;
  onCreatePoll: (poll: CreateChatPoll, request: (body: object) => RequestInit) => Promise<void>;
}) {
  const { draft, attachment, incoming, announcement, photoError, photosAllowed, addPhoto, composerId, choice, fileInput, menuOpen, setMenuOpen, actionsWrap, actionsButton, menuId } = composer;
  // The menu offers only what is on, and is not there at all when it would be empty.
  const meetupsOn = areaOn(community.features, "meetups");
  const discussionsOn = areaOn(community.features, "discussions");
  const canShare = source.sharing && (meetupsOn || discussionsOn);
  const cardId = useId();
  const promptId = useId();
  const hintId = useId();
  const [touchKeyboard] = useState(isTouchKeyboard);
  const [pollOpen, setPollOpen] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  // The shared toast floats just above the composer while it is on the page.
  useLayoutEffect(() => form.current ? shareRoomFromBottom(form.current, "--composer-room") : undefined, []);
  const canSend = !((!draft.trim() && !attachment) || !!incoming || !!outbound);
  // Mentions belong to the shared feeds; a direct conversation has none. Owners and admins may mention everyone.
  const mention = useMentionSuggestions({
    communityId: community.id, everyone: canAdminister(community.membership.role), enabled: source.kind === "feed",
    value: draft, maxLength: 2_000, onValueChange: composer.setDraft,
  });
  return <><form ref={form} className="chat-composer" data-release-editing={Boolean(draft || attachment || incoming || outbound) || undefined} onSubmit={(event) => void onSubmit(event)}
    onDragOver={(event) => { if (photosAllowed && event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
    onDrop={(event) => {
      if (!photosAllowed) return;
      event.preventDefault();
      addPhoto(pickedImage(event.dataTransfer.files, true));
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
    {attachment?.kind === "photo" && !incoming && <PhotoDraftCard id={cardId} previewUrl={attachment.previewUrl} onRemove={composer.removeAttachment} />}
    {attachment && attachment.kind !== "photo" && !incoming && <div className="chat-attachment">
      <ChatAttachmentCard id={cardId} attachment={attachment} slug={community.slug} navigate={navigate} />
      <Button type="button" variant="quiet" onClick={composer.removeAttachment}>Remove attachment</Button></div>}
    <InlineError>{photoError}</InlineError>
    <div className="chat-composer-field">
      <div className="chat-composer-actions" ref={actionsWrap}
        onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false); }}
        onKeyDown={(event) => { if (event.key === "Escape" && menuOpen) { event.preventDefault(); setMenuOpen(false); actionsButton.current?.focus(); } }}>
        <Button type="button" variant="quiet" className="chat-composer-icon" ref={actionsButton} aria-label="Chat actions" title="Chat actions" aria-expanded={menuOpen} aria-controls={menuOpen ? menuId : undefined}
          onClick={() => setMenuOpen((open) => !open)}>
          <Icon name="plus" size={22} />
        </Button>
        {menuOpen && <div className="chat-composer-menu" id={menuId}>
          {photosAllowed && <button type="button" onClick={() => { setMenuOpen(false); fileInput.current?.click(); }}><Icon name="image" size={18} />Add a photo</button>}
          {canShare && <>
            {meetupsOn && <a href={`/c/${encodeURIComponent(community.slug)}/meetups`} onClick={(event) => { setMenuOpen(false); clientLink(navigate)(event); }}><Icon name="calendar" size={18} />Share a Meetup</a>}
            {discussionsOn && <a href={`/c/${encodeURIComponent(community.slug)}/conversations`} onClick={(event) => { setMenuOpen(false); clientLink(navigate)(event); }}><Icon name="list" size={18} />Share a Discussion</a>}
          </>}
          <button type="button" disabled={Boolean(outbound || incoming)} onClick={() => {
            actionsButton.current?.focus();
            setMenuOpen(false);
            setPollOpen(true);
          }}><Icon name="choice" size={18} />Create a poll</button>
        </div>}
      </div>
      {photosAllowed && <input ref={fileInput} type="file" accept="image/*" hidden tabIndex={-1} onChange={(event) => {
        addPhoto(event.currentTarget.files?.[0]);
        event.currentTarget.value = "";
      }} />}
      <Textarea className="chat-composer-input" aria-label={attachment ? "Message (optional)" : "Message"} id={composerId} name="message" placeholder={attachment?.kind === "photo" ? "Add a caption (optional)" : source.placeholder} value={draft} {...mention.inputProps}
        onPaste={(event) => {
          const pasted = photosAllowed ? pickedImage(event.clipboardData.files, false) : undefined;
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
    </div>
    {mention.list}
    <p className="sr-only" id={hintId}>{touchKeyboard ? "Enter adds a line break. Use the Send button to send." : "Enter sends. Shift+Enter adds a line break."}</p>
    <Button type="submit" className="chat-composer-icon chat-composer-send" aria-label="Send" title="Send" disabled={!canSend} aria-describedby={incoming ? promptId : undefined}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" /></svg>
    </Button>
    <p className="sr-only" role="status">{announcement}</p>
  </form>
  {pollOpen && <CreatePollDialog direct={source.kind === "direct"} existingAttachment={attachment ? (attachment.kind === "photo" ? "the photo" : "the shared item") : undefined}
    onClose={() => setPollOpen(false)} onCreate={async (poll, request) => {
      await onCreatePoll(poll, request);
      setPollOpen(false);
    }} />}
  </>;
}
