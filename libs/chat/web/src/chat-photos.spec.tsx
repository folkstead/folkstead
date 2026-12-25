import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage, ChatPage } from "@folkstead/contracts/chat";
import type { Community } from "@folkstead/contracts/community";
import { NoticeContext } from "#platform/web";
import { ChatPageView } from "./chat";
import { clearChatDrafts, stageChatMeetup } from "#messaging/web";

const community: Community = {
  id: "635e6d96-edfa-417a-976d-5e7df718e19f",
  slug: "sunday-table",
  name: "Sunday Table",
  purpose: "Share food.",
  guidelines: "Make room for everyone.",
  theme: "clay",
  timeZone: "UTC",
  hasLogo: false, features: ["members-directory", "discussions", "meetups", "chat", "announcements", "direct-messages"],
  membership: { displayName: "North", role: "member" },
};
const base = "/api/communities/" + community.id + "/chat/community";
const photoId = "5f0f6d0e-2c5f-4a7c-9e4e-0a1b2c3d4e5f";

const river: ChatMessage = {
  id: "f2bc488f-2120-4b20-b00d-cf188761c507", feed: "community", sequence: 4, version: 1, body: null,
  createdAt: "2026-12-10T18:00:00.000Z", updatedAt: "2026-12-10T18:00:00.000Z",
  author: { id: "405a1877-a1bd-4c1d-8fe4-08e00a97219f", displayName: "River" },
  isOwn: false, edited: false, removed: false, quote: null, meetup: null, thread: null, photo: { width: 400, height: 300 },
  reactions: [], reactionRevision: 0, pinned: false, pinRevision: 0, mentions: [], mentionsYou: false,
};
const initial: ChatPage = {
  items: [], hasOlder: false, hasNewer: false, changeCursor: 7, feedHead: 4, readSequence: 4, firstUnreadSequence: null, unreadCount: 0,
  viewerMembershipId: "c622cd3a-0ef1-46fa-afae-10ca8f16b79a", photosEnabled: true,
};
const meetup = {
  id: "11ebc2cf-0cff-417b-94c8-394d56cae67e", title: "Garden Meetup", mode: "in-person" as const,
  status: "proposed" as const, startAt: "2040-01-15T20:00:00.000Z", durationMinutes: 60, planningZone: "America/New_York", version: 1,
};

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  clearChatDrafts();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("EventSource", class { close() {} addEventListener() {} });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  vi.useRealTimers();
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** An upload that answers from the stubbed `fetch`, as every other request does. */
class UploadRequest {
  static sent: UploadRequest[] = [];
  upload: { onprogress?: () => void } = {};
  onload?: () => void;
  onerror?: () => void;
  onabort?: () => void;
  onloadend?: () => void;
  status = 0;
  responseText = "";
  aborted = false;
  private address = { method: "GET", url: "" };
  private readonly headers = new Headers();
  open(method: string, url: string) { this.address = { method, url }; }
  setRequestHeader(name: string, value: string) { this.headers.set(name, value); }
  getAllResponseHeaders() { return ""; }
  abort() {
    this.aborted = true;
    this.onabort?.();
    this.onloadend?.();
  }
  send(body: File) {
    UploadRequest.sent.push(this);
    void fetch(this.address.url, { method: this.address.method, headers: this.headers, body }).then(async (response) => {
      this.responseText = await response.text();
      this.status = response.status;
      if (!this.aborted) this.onload?.();
    }, () => this.onerror?.()).finally(() => this.onloadend?.());
  }
}

type Handler = (input: string, init?: RequestInit) => Promise<Response>;
function stubFetch(handler: Handler) {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  vi.stubGlobal("fetch", vi.fn((input: string, init?: RequestInit) => {
    if (input.endsWith("/pins")) return Promise.resolve(Response.json({ items: [], nextCursor: null, changeCursor: 0 }));
    calls.push({ url: input, init });
    return handler(input, init);
  }));
  UploadRequest.sent = [];
  vi.stubGlobal("XMLHttpRequest", UploadRequest);
  return calls;
}

function render(overrides: Partial<ChatPage> = {}, feed: "community" | "announcements" = "community", role: "owner" | "member" = "member") {
  return act(() => Promise.resolve(root.render(
    <ChatPageView community={{ ...community, membership: { displayName: "North", role } }} feed={feed} initial={{ ...initial, ...overrides }} contextMessageId={undefined} />,
  )));
}
const interact = (action: () => void) => act(() => { action(); return Promise.resolve(); });
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

function button(name: string, within: ParentNode = container) {
  const match = [...within.querySelectorAll("button")].find((candidate) => (candidate.getAttribute("aria-label") ?? candidate.textContent?.trim()) === name);
  if (!match) throw new Error("Missing button: " + name);
  return match;
}
function textarea() {
  const field = container.querySelector("textarea[name=message]");
  if (!(field instanceof HTMLTextAreaElement)) throw new Error("Missing message field");
  return field;
}
function write(value: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(textarea(), value);
  textarea().dispatchEvent(new Event("input", { bubbles: true }));
}
function photoFile(type = "image/jpeg", size = 1_000) {
  const file = new File([new Uint8Array(8)], "IMG_0001.jpg", { type });
  Object.defineProperty(file, "size", { value: size });
  return file;
}
function choose(file: File) {
  const input = container.querySelector<HTMLInputElement>("input[type=file]");
  if (!input) throw new Error("Missing file input");
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  return interact(() => input.dispatchEvent(new Event("change", { bubbles: true })));
}
const composerStatus = () => container.querySelector(".chat-composer [role=status].sr-only")?.textContent;
const uploaded = { id: photoId, width: 400, height: 300 };
const own = (body: string | null): ChatMessage => ({ ...river, id: "a60f3249-b8c5-4c0b-a239-b1c87352fd29", sequence: 5, body, isOwn: true, author: { id: "c622cd3a-0ef1-46fa-afae-10ca8f16b79a", displayName: "North" } });

it("offers Add a photo first in Chat actions, only while the viewer may add a photo", async () => {
  stubFetch(() => Promise.resolve(Response.json({})));
  await render();
  await interact(() => button("Chat actions").click());
  const entries = [...container.querySelectorAll(".chat-composer-menu > *")].map((entry) => entry.textContent);
  expect(entries).toEqual(["Add a photo", "Share a Meetup", "Share a Discussion", "Create a poll"]);
  expect(container.querySelector<HTMLInputElement>("input[type=file]")?.accept).toBe("image/*");
  act(() => root.unmount());
  root = createRoot(container);
  await render({ photosEnabled: false });
  await interact(() => button("Chat actions").click());
  expect([...container.querySelectorAll(".chat-composer-menu > *")].map((entry) => entry.textContent)).toEqual(["Share a Meetup", "Share a Discussion", "Create a poll"]);
  expect(container.querySelector("input[type=file]")).toBeNull();
  act(() => root.unmount());
  root = createRoot(container);
});

it("offers Add a photo alone in Announcements for the owner, uploads it there, and shows it in the timeline", async () => {
  const announcements = "/api/communities/" + community.id + "/chat/announcements";
  const calls = stubFetch((url) => Promise.resolve(url.endsWith("/photos")
    ? Response.json(uploaded, { status: 201 })
    : Response.json({ ...own("Dinner is on"), feed: "announcements", sequence: 1 })));
  await render({}, "announcements", "owner");
  await interact(() => button("Chat actions").click());
  expect([...container.querySelectorAll(".chat-composer-menu > *")].map((entry) => entry.textContent)).toEqual(["Add a photo", "Create a poll"]);
  await interact(() => button("Add a photo").click());
  await choose(photoFile());
  await interact(() => write("Dinner is on"));
  await interact(() => button("Send").click());
  await settle();
  expect(calls.map((call) => call.url)).toEqual([announcements + "/photos", announcements + "/messages"]);
  expect(container.querySelector("button.chat-photo img")?.getAttribute("src")).toBe(announcements + "/messages/" + own("").id + "/photo");
});

it("shows no photo action in Announcements when photos are not allowed there, and no composer for a member", async () => {
  stubFetch(() => Promise.resolve(Response.json({})));
  await render({ photosEnabled: false }, "announcements", "owner");
  expect(container.querySelector("input[type=file]")).toBeNull();
  await interact(() => button("Chat actions").click());
  expect([...container.querySelectorAll(".chat-composer-menu > *")].map((entry) => entry.textContent)).toEqual(["Create a poll"]);
  act(() => root.unmount());
  root = createRoot(container);
  await render({}, "announcements", "member");
  expect(container.querySelector("textarea[name=message]")).toBeNull();
});

it("previews a chosen photo where a Meetup would sit, allows sending without text, and removes it", async () => {
  stubFetch(() => Promise.resolve(Response.json({})));
  await render();
  expect(textarea().placeholder).toBe("Message as North");
  await interact(() => button("Chat actions").click());
  await interact(() => button("Add a photo").click());
  expect(container.querySelector(".chat-composer-menu")).toBeNull();
  await choose(photoFile());
  const preview = container.querySelector(".chat-composer .chat-photo-draft");
  expect(preview?.textContent).toContain("Photo");
  expect(composerStatus()).toBe("Photo attached.");
  expect(textarea().placeholder).toBe("Add a caption (optional)");
  expect(textarea().required).toBe(false);
  expect(button("Send").disabled).toBe(false);
  expect(document.activeElement).toBe(textarea());
  await interact(() => button("Remove photo").click());
  expect(container.querySelector(".chat-photo-draft")).toBeNull();
  expect(button("Send").disabled).toBe(true);
  expect(textarea().placeholder).toBe("Message as North");
  expect(document.activeElement).toBe(textarea());
});

it.each([
  ["a photo over 8 MB", () => photoFile("image/jpeg", 8 * 1024 * 1024 + 1), "This photo is too large. Choose one under 8 MB."],
  ["a file that is not an image", () => photoFile("application/pdf"), "This file is not a photo. Choose a JPEG, PNG, or WebP image."],
])("keeps the draft and says why when %s is chosen", async (_name, file, message) => {
  stubFetch(() => Promise.resolve(Response.json({})));
  await render();
  await interact(() => write("Keep this caption"));
  await interact(() => button("Chat actions").click());
  await interact(() => button("Add a photo").click());
  await choose(file());
  expect(container.querySelector(".chat-composer [role=alert]")?.textContent).toBe(message);
  expect(container.querySelector(".chat-photo-draft")).toBeNull();
  expect(textarea().value).toBe("Keep this caption");
});

it("attaches a pasted or dropped photo, and ignores pasted text", async () => {
  stubFetch(() => Promise.resolve(Response.json({})));
  await render();
  const paste = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(paste, "clipboardData", { value: { files: [photoFile("image/png")] } });
  await interact(() => { textarea().dispatchEvent(paste); });
  expect(paste.defaultPrevented).toBe(true);
  expect(container.querySelector(".chat-photo-draft")).not.toBeNull();
  await interact(() => button("Remove photo").click());
  const text = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(text, "clipboardData", { value: { files: [] } });
  await interact(() => { textarea().dispatchEvent(text); });
  expect(text.defaultPrevented).toBe(false);
  const drop = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(drop, "dataTransfer", { value: { files: [photoFile("image/webp")], types: ["Files"] } });
  await interact(() => { container.querySelector(".chat-composer")?.dispatchEvent(drop); });
  expect(drop.defaultPrevented).toBe(true);
  expect(container.querySelector(".chat-photo-draft")).not.toBeNull();
});

it("uploads the photo under its own key, then sends it with the caption and shows it in the timeline", async () => {
  const calls = stubFetch((url) => Promise.resolve(url.endsWith("/photos")
    ? Response.json(uploaded, { status: 201 })
    : Response.json(own("Soup night"))));
  await render();
  await choose(photoFile());
  await interact(() => write("Soup night"));
  await interact(() => button("Send").click());
  await settle();
  const [upload, message] = calls;
  expect(upload?.url).toBe(base + "/photos");
  expect(upload?.init?.method).toBe("POST");
  expect(upload?.init?.body).toBeInstanceOf(File);
  expect(new Headers(upload?.init?.headers).get("content-type")).toBe("image/jpeg");
  expect(new Headers(upload?.init?.headers).get("idempotency-key")).toMatch(/^[0-9a-f-]{36}$/);
  expect(message?.url).toBe(base + "/messages");
  expect(JSON.parse(typeof message?.init?.body === "string" ? message.init.body : "null")).toEqual({ body: "Soup night", photoId });
  expect(container.querySelector(".chat-outbound")).toBeNull();
  const photo = container.querySelector<HTMLButtonElement>(".chat-message button.chat-photo");
  expect(photo?.getAttribute("aria-label")).toBe("Photo from North: Soup night. Open full size");
  expect(photo?.querySelector("img")?.getAttribute("src")).toBe(base + "/messages/" + own("").id + "/photo");
  expect(container.querySelector(".chat-message .message-text")?.textContent).toBe("Soup night");
});

it("does not send twice while the first send is in flight", async () => {
  const pending = Promise.withResolvers<Response>();
  const calls = stubFetch(() => pending.promise);
  await render();
  await choose(photoFile());
  await interact(() => button("Send").click());
  expect(container.querySelector(".chat-composer")?.textContent).not.toContain("Remove photo");
  expect(button("Send").disabled).toBe(true);
  await interact(() => { container.querySelector("form")?.requestSubmit(); });
  expect(calls).toHaveLength(1);
  expect(container.querySelector(".chat-outbound img")).not.toBeNull();
});

it("retries a failed message without uploading the photo again or duplicating the message", async () => {
  let messages = 0;
  const calls = stubFetch((url) => {
    if (url.endsWith("/photos")) return Promise.resolve(Response.json(uploaded, { status: 201 }));
    messages += 1;
    return messages === 1 ? Promise.reject(new TypeError("Lost response")) : Promise.resolve(Response.json({ ...own(null), sequence: 1 }));
  });
  await render();
  await choose(photoFile());
  await interact(() => button("Send").click());
  await settle();
  expect(container.querySelector(".chat-outbound")?.textContent).toContain("This may not have been sent.");
  await interact(() => button("Retry").click());
  await settle();
  expect(calls.map((call) => call.url)).toEqual([base + "/photos", base + "/messages", base + "/messages"]);
  expect(new Headers(calls[2]?.init?.headers).get("idempotency-key")).toBe(new Headers(calls[1]?.init?.headers).get("idempotency-key"));
  expect(calls[2]?.init?.body).toBe(calls[1]?.init?.body);
  expect(container.querySelector(".chat-outbound")).toBeNull();
  expect(container.querySelectorAll("button.chat-photo")).toHaveLength(1);
});

it("lets the member discard a failed photo", async () => {
  stubFetch(() => Promise.reject(new TypeError("Offline")));
  await render();
  await choose(photoFile());
  await interact(() => button("Send").click());
  await settle();
  await interact(() => button("Discard").click());
  expect(container.querySelector(".chat-outbound")).toBeNull();
});

it.each([
  [429, "CHAT_PHOTO_RATE_LIMITED", "You can send 30 photos an hour. Try again later."],
  [400, "INVALID_CHAT_PHOTO", "We couldn’t use this photo. Choose a JPEG, PNG, or WebP image."],
  [413, "CHAT_PHOTO_TOO_LARGE", "This photo is too large. Choose one under 8 MB."],
  [404, "CHAT_PHOTOS_DISABLED", "Photos are turned off in Community Chat."],
])("returns the caption and photo to the composer with a reason when the upload is refused (%s)", async (status, code, message) => {
  stubFetch(() => Promise.resolve(Response.json({ code }, { status })));
  await render();
  await choose(photoFile());
  await interact(() => write("My caption"));
  await interact(() => button("Send").click());
  await settle();
  expect(container.querySelector(".chat-outbound")).toBeNull();
  expect(container.querySelector(".chat-composer [role=alert]")?.textContent).toBe(message);
  expect(textarea().value).toBe("My caption");
  expect(container.querySelector(".chat-photo-draft")).not.toBeNull();
});

/** What the member can still choose from Chat actions, and whether a pasted photo would still attach. */
async function offeredAfterRefusal() {
  await interact(() => button("Chat actions").click());
  const entries = [...container.querySelectorAll(".chat-composer-menu > *")].map((entry) => entry.textContent);
  const paste = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(paste, "clipboardData", { value: { files: [photoFile("image/png")] } });
  await interact(() => { textarea().dispatchEvent(paste); });
  return { entries, pasteTaken: paste.defaultPrevented, fileInput: container.querySelector("input[type=file]") };
}

it("stops offering Add a photo and keeps the caption and photo when photos were turned off before the upload", async () => {
  const calls = stubFetch(() => Promise.resolve(Response.json({ code: "CHAT_PHOTOS_DISABLED" }, { status: 404 })));
  await render();
  await choose(photoFile());
  await interact(() => write("My caption"));
  await interact(() => button("Send").click());
  await settle();
  expect(calls.map((call) => call.url)).toEqual([base + "/photos"]);
  expect(container.querySelector(".chat-outbound")).toBeNull();
  expect(container.querySelector(".chat-composer [role=alert]")?.textContent).toBe("Photos are turned off in Community Chat.");
  expect(composerStatus()).toBe("Photos are turned off in Community Chat.");
  expect(textarea().value).toBe("My caption");
  expect(container.querySelector(".chat-photo-draft")).not.toBeNull();
  await interact(() => button("Remove photo").click());
  const offered = await offeredAfterRefusal();
  expect(offered.entries).toEqual(["Share a Meetup", "Share a Discussion", "Create a poll"]);
  expect(offered.fileInput).toBeNull();
  expect(offered.pasteTaken).toBe(false);
  expect(container.querySelector(".chat-photo-draft")).toBeNull();
});

it("stops offering Add a photo and keeps the caption and photo when photos were turned off before the send", async () => {
  const calls = stubFetch((url) => Promise.resolve(url.endsWith("/photos")
    ? Response.json(uploaded, { status: 201 })
    : Response.json({ code: "CHAT_PHOTOS_DISABLED" }, { status: 404 })));
  await render();
  await choose(photoFile());
  await interact(() => write("My caption"));
  await interact(() => button("Send").click());
  await settle();
  expect(calls.map((call) => call.url)).toEqual([base + "/photos", base + "/messages"]);
  expect(container.querySelector(".chat-outbound")).toBeNull();
  expect(container.textContent).not.toContain("Failed to send");
  expect(container.querySelector(".chat-composer [role=alert]")?.textContent).toBe("Photos are turned off in Community Chat.");
  expect(textarea().value).toBe("My caption");
  expect(container.querySelector(".chat-photo-draft")).not.toBeNull();
  await interact(() => button("Remove photo").click());
  const offered = await offeredAfterRefusal();
  expect(offered.entries).toEqual(["Share a Meetup", "Share a Discussion", "Create a poll"]);
  expect(offered.pasteTaken).toBe(false);
});

it("keeps the message with Retry and Add a photo when the send fails for a reason a retry can fix", async () => {
  stubFetch((url) => Promise.resolve(url.endsWith("/photos")
    ? Response.json(uploaded, { status: 201 })
    : Response.json({ code: "INTERNAL_ERROR" }, { status: 500 })));
  await render();
  await choose(photoFile());
  await interact(() => button("Send").click());
  await settle();
  expect(container.querySelector(".chat-outbound")?.textContent).toContain("This may not have been sent.");
  expect(button("Retry")).toBeDefined();
  expect(container.textContent).not.toContain("Photos are turned off");
  expect(container.querySelector("input[type=file]")).not.toBeNull();
});

it("treats a send refused with COMMUNITY_NOT_FOUND as a failed send, not as photos turned off", async () => {
  stubFetch((url) => Promise.resolve(url.endsWith("/photos")
    ? Response.json(uploaded, { status: 201 })
    : Response.json({ code: "COMMUNITY_NOT_FOUND" }, { status: 404 })));
  await render();
  await choose(photoFile());
  await interact(() => button("Send").click());
  await settle();
  expect(container.querySelector(".chat-outbound")?.textContent).toContain("Failed to send");
  expect(button("Retry")).toBeDefined();
  expect(container.textContent).not.toContain("Photos are turned off");
  expect(container.querySelector("input[type=file]")).not.toBeNull();
});

it("asks which attachment to keep when a photo is added to a Meetup, with Keep photo", async () => {
  stubFetch(() => Promise.resolve(Response.json({})));
  stageChatMeetup(community.id, meetup);
  await render();
  await interact(() => button("Chat actions").click());
  await interact(() => button("Add a photo").click());
  await choose(photoFile());
  const group = container.querySelector<HTMLElement>('.chat-composer [role="group"]');
  expect(group?.textContent).toContain("A message can have one attachment. Choose which to keep.");
  expect([...group?.querySelectorAll("button") ?? []].map((item) => item.textContent)).toEqual(["Keep Meetup Garden Meetup", "Keep photo Photo"]);
  expect(button("Send").disabled).toBe(true);
  await interact(() => button("Keep photo Photo").click());
  expect(container.querySelector(".chat-photo-draft")).not.toBeNull();
  expect(container.querySelector(".chat-composer .chat-card")).toBeNull();
  expect(composerStatus()).toBe("Photo attached.");
});

it("shows a photo in the timeline at its stored proportions, with its caption beneath", async () => {
  stubFetch(() => Promise.resolve(Response.json({})));
  await render({ items: [{ ...river, body: "The view" }] });
  const photo = container.querySelector<HTMLButtonElement>("button.chat-photo");
  expect(photo?.getAttribute("aria-label")).toBe("Photo from River: The view. Open full size");
  expect(photo?.style.aspectRatio).toBe("400 / 300");
  const image = photo?.querySelector("img");
  expect(image?.getAttribute("width")).toBe("400");
  expect(image?.getAttribute("height")).toBe("300");
  expect(image?.getAttribute("alt")).toBe("");
  expect(photo?.nextElementSibling?.textContent).toBe("The view");
});

it("names a caption-less photo by its sender and shows nothing for a removed message", async () => {
  stubFetch(() => Promise.resolve(Response.json({})));
  await render({ items: [river, { ...own(null), id: "b60f3249-b8c5-4c0b-a239-b1c87352fd29", sequence: 6, removed: true, photo: null }] });
  expect(container.querySelector("button.chat-photo")?.getAttribute("aria-label")).toBe("Photo from River. Open full size");
  expect(container.querySelectorAll("button.chat-photo")).toHaveLength(1);
});

it("opens the photo full size with its sender, time, caption, Save and Close, and returns focus on Close", async () => {
  stubFetch(() => Promise.resolve(Response.json({})));
  await render({ items: [{ ...river, body: "The view" }] });
  const photo = container.querySelector<HTMLButtonElement>("button.chat-photo");
  photo?.focus();
  await interact(() => photo?.click());
  const viewer = container.querySelector<HTMLDialogElement>("dialog.chat-photo-viewer");
  expect(viewer?.open).toBe(true);
  expect(viewer?.getAttribute("aria-label")).toBe("Photo from River");
  expect(viewer?.textContent).toContain("River");
  expect(viewer?.querySelector("time")?.getAttribute("datetime")).toBe(river.createdAt);
  expect(viewer?.querySelector(".chat-photo-caption")?.textContent).toBe("The view");
  expect(viewer?.querySelector("img")?.getAttribute("src")).toBe(base + "/messages/" + river.id + "/photo");
  const save = [...viewer?.querySelectorAll("a") ?? []].find((link) => link.textContent === "Save");
  expect(save?.getAttribute("href")).toBe(base + "/messages/" + river.id + "/photo");
  expect(save?.hasAttribute("download")).toBe(true);
  expect(save?.getAttribute("download")).not.toContain("IMG");
  await interact(() => button("Close", viewer ?? container).click());
  expect(container.querySelector("dialog.chat-photo-viewer")).toBeNull();
  expect(document.activeElement).toBe(photo);
});

it("closes the full-size view with Escape and returns focus to the photo", async () => {
  stubFetch(() => Promise.resolve(Response.json({})));
  await render({ items: [river] });
  const photo = container.querySelector<HTMLButtonElement>("button.chat-photo");
  photo?.focus();
  await interact(() => photo?.click());
  await interact(() => { container.querySelector("dialog.chat-photo-viewer")?.dispatchEvent(new Event("cancel", { cancelable: true })); });
  expect(container.querySelector("dialog.chat-photo-viewer")).toBeNull();
  expect(document.activeElement).toBe(photo);
});

it("still opens message actions when a touch is held on the photo, without opening it full size", async () => {
  vi.useFakeTimers();
  stubFetch(() => Promise.resolve(Response.json({})));
  await render({ items: [river] });
  const photo = container.querySelector<HTMLButtonElement>("button.chat-photo");
  await interact(() => {
    photo?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: 1, pointerType: "touch", isPrimary: true }));
  });
  await act(() => { vi.advanceTimersByTime(500); return Promise.resolve(); });
  expect(container.querySelector("dialog.sheet[open]")).not.toBeNull();
  await interact(() => photo?.click());
  expect(container.querySelector("dialog.chat-photo-viewer")).toBeNull();
});

it("quotes a photo message as Photo when replying", async () => {
  stubFetch(() => Promise.resolve(Response.json({})));
  await render({ items: [river] });
  await interact(() => button("Message actions", container.querySelector("#message-" + river.id) ?? container).click());
  await interact(() => button("Reply", container.querySelector("dialog") ?? container).click());
  expect(container.querySelector(".chat-replying")?.textContent).toContain("Replying to River: Photo");
});

describe("a photo message that hangs while sending", () => {
  const uploadWait = 30_000;
  const messageWait = 15_000;
  const slow = "This is taking longer than usual.";
  const upload = (index: number) => {
    const found = UploadRequest.sent[index];
    if (!found) throw new Error("Missing upload " + index);
    return found;
  };
  const never = () => new Promise<Response>(() => undefined);
  const pass = (time: number) => act(async () => { await vi.advanceTimersByTimeAsync(time); });
  const pending = () => container.querySelector(".chat-outbound");
  const press = async (name: string) => { await interact(() => button(name).click()); await pass(0); };
  const posts = (calls: ReturnType<typeof stubFetch>) => calls.filter(({ init }) => init?.method === "POST");
  const keyOf = (call: { init: RequestInit | undefined } | undefined) => new Headers(call?.init?.headers).get("idempotency-key");
  const mine = () => ({ ...own("Soup night"), createdAt: new Date().toISOString() });
  let notices: string[] = [];
  let wake: () => void = () => undefined;
  beforeEach(() => {
    vi.useFakeTimers();
    notices = [];
    const stream = new EventTarget();
    wake = () => { stream.dispatchEvent(new Event("wakeup")); };
    vi.stubGlobal("EventSource", class { close() {} addEventListener(...args: Parameters<EventTarget["addEventListener"]>) { stream.addEventListener(...args); } });
  });

  async function show(feed: "community" | "announcements" = "community", key = "first") {
    await act(() => Promise.resolve(root.render(<NoticeContext.Provider value={(text) => { notices.push(text); }}>
      <ChatPageView key={key} community={{ ...community, membership: { displayName: "North", role: "owner" } }} feed={feed} initial={initial} contextMessageId={undefined} />
    </NoticeContext.Provider>)));
  }
  async function sendPhoto() {
    await choose(photoFile("image/jpeg", 6_000_000));
    await interact(() => write("Soup night"));
    await press("Send");
    await interact(() => write("Bring a bowl"));
  }

  it("leaves a slow upload alone while it still moves, and offers the choice once it stands still", async () => {
    const calls = stubFetch(never);
    await show();
    await sendPhoto();
    for (let part = 0; part < 20; part++) {
      await pass(uploadWait - 1);
      expect(pending()?.textContent).not.toContain(slow);
      upload(0).upload.onprogress?.();
    }
    await pass(uploadWait);
    expect(pending()?.textContent).toContain(slow);
    expect(pending()?.querySelector("img, .chat-photo-thumb")).not.toBeNull();
    // It moves again, so there is nothing to choose.
    await interact(() => upload(0).upload.onprogress?.());
    expect(pending()?.textContent).not.toContain(slow);
    expect(upload(0).aborted).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it.each(["community", "announcements"] as const)("retries an upload under its own key, then posts the message once (%s)", async (feed) => {
    let uploads = 0;
    const calls = stubFetch((url) => url.endsWith("/photos") ? ++uploads === 1 ? never() : Promise.resolve(Response.json(uploaded)) : Promise.resolve(Response.json({ ...mine(), feed })));
    await show(feed);
    await sendPhoto();
    await pass(uploadWait);
    await press("Retry");
    expect(upload(0).aborted).toBe(true);
    const [first, second, message] = posts(calls);
    expect(posts(calls)).toHaveLength(3);
    expect(keyOf(second)).toBe(keyOf(first));
    expect(second?.init?.body).toBe(first?.init?.body);
    expect(JSON.parse(typeof message?.init?.body === "string" ? message.init.body : "null")).toEqual({ body: "Soup night", photoId });
    expect(pending()).toBeNull();
    expect(container.querySelectorAll("button.chat-photo")).toHaveLength(1);
    expect(textarea().value).toBe("Bring a bowl");
    expect(button("Send").disabled).toBe(false);
  });

  it("goes on by itself when the upload finishes after the offer", async () => {
    const first = Promise.withResolvers<Response>();
    const calls = stubFetch((url) => url.endsWith("/photos") ? first.promise : Promise.resolve(Response.json(mine())));
    await show();
    await sendPhoto();
    await pass(uploadWait);
    await interact(() => first.resolve(Response.json(uploaded)));
    await pass(0);
    expect(posts(calls)).toHaveLength(2);
    expect(pending()).toBeNull();
    expect(container.querySelectorAll("button.chat-photo")).toHaveLength(1);
  });

  it("retries only the message when the photo is stored", async () => {
    let messages = 0;
    const calls = stubFetch((url) => url.endsWith("/photos") ? Promise.resolve(Response.json(uploaded)) : ++messages === 1 ? never() : Promise.resolve(Response.json(mine())));
    await show();
    await sendPhoto();
    await pass(messageWait - 1);
    expect(pending()?.textContent).not.toContain(slow);
    await pass(1);
    expect(pending()?.textContent).toContain(slow);
    await press("Retry");
    const [upload, first, second] = posts(calls);
    expect(posts(calls).map(({ url }) => url)).toEqual([base + "/photos", base + "/messages", base + "/messages"]);
    expect(upload?.init?.body).toBeInstanceOf(File);
    expect(keyOf(second)).toBe(keyOf(first));
    expect(second?.init?.body).toBe(first?.init?.body);
    expect(pending()).toBeNull();
    expect(container.querySelectorAll("button.chat-photo")).toHaveLength(1);
  });

  it.each(["community", "announcements"] as const)("posts it once when the server took the message but its answer hangs (%s)", async (feed) => {
    const kept = new Map<string | null, ChatMessage>();
    const calls = stubFetch((url, init) => {
      if (init?.method !== "POST") return never();
      if (url.endsWith("/photos")) return Promise.resolve(Response.json(uploaded));
      const key = keyOf({ init });
      const again = kept.has(key);
      const sent: unknown = JSON.parse(typeof init.body === "string" ? init.body : "null");
      const next = sent instanceof Object && "photoId" in sent ? {} : { id: "a60f3249-b8c5-4c0b-a239-b1c87352fd30", sequence: 6, body: "Bring a bowl", photo: null };
      const row = kept.get(key) ?? { ...mine(), feed, ...next };
      kept.set(key, row);
      return kept.size === 1 && !again ? never() : Promise.resolve(Response.json(row));
    });
    await show(feed);
    await sendPhoto();
    await pass(messageWait);
    await press("Retry");
    expect(pending()).toBeNull();
    expect(kept.size).toBe(1);
    expect(container.querySelectorAll("button.chat-photo")).toHaveLength(1);
    await press("Send");
    expect(pending()).toBeNull();
    expect(container.querySelectorAll("button.chat-photo")).toHaveLength(1);
    expect([...container.querySelectorAll(".chat-message .message-text")].map((text) => text.textContent).toSorted()).toEqual(["Bring a bowl", "Soup night"]);
    expect(posts(calls).map(({ url }) => url.split("/").at(-1))).toEqual(["photos", "messages", "messages", "messages"]);
  });

  it.each<[string, () => Promise<Response>]>([
    ["the connection drops", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["the server fails", () => Promise.resolve(new Response(null, { status: 500 }))],
  ])("says it failed when %s during the upload, with nothing said on Discard, because the message was never sent", async (_why, answer) => {
    stubFetch(answer);
    await show();
    await sendPhoto();
    expect(pending()?.querySelector("[role=alert]")?.textContent).toBe("Failed to send");
    await press("Discard");
    expect(notices).toEqual([]);
  });

  const otherCommunity = { ...community, id: "1b0f5a52-5c0e-4c0c-8f0a-6a3f3f1c7a10", slug: "morning-grove", name: "Morning Grove" };
  const switchCommunity = () => act(() => Promise.resolve(root.render(
    <ChatPageView key="other" community={otherCommunity} feed="community" initial={initial} contextMessageId={undefined} />,
  )));

  it("still posts the message once, where it was sent, when the upload finishes after changing community", async () => {
    const first = Promise.withResolvers<Response>();
    const calls = stubFetch((url) => url.endsWith("/photos") ? first.promise : Promise.resolve(Response.json(mine())));
    await show();
    await sendPhoto();
    await switchCommunity();
    expect(upload(0).aborted).toBe(false);
    await interact(() => first.resolve(Response.json(uploaded)));
    await pass(messageWait);
    expect(posts(calls).map(({ url }) => url)).toEqual([base + "/photos", base + "/messages"]);
    expect(pending()).toBeNull();
    expect(container.querySelector(".chat-message, button.chat-photo")).toBeNull();
    expect(container.textContent).not.toContain("Soup night");
    expect(textarea().value).toBe("");
  });

  it.each([
    ["from the conversation", () => Promise.resolve()],
    ["after changing community", switchCommunity],
  ])("never posts the message when the member signs out during the upload (%s)", async (_where, before) => {
    const first = Promise.withResolvers<Response>();
    const calls = stubFetch(() => first.promise);
    await show();
    await sendPhoto();
    await before();
    await interact(() => root.render(null));
    await interact(() => clearChatDrafts());
    expect(upload(0).aborted).toBe(true);
    await interact(() => first.resolve(Response.json(uploaded)));
    await pass(messageWait);
    expect(posts(calls).map(({ url }) => url)).toEqual([base + "/photos"]);
  });

  it("sends nothing after Discard during the upload, and says nothing, because the message was never sent", async () => {
    const first = Promise.withResolvers<Response>();
    const calls = stubFetch(() => first.promise);
    await show();
    await sendPhoto();
    await pass(uploadWait);
    await press("Discard");
    expect(upload(0).aborted).toBe(true);
    await interact(() => first.resolve(Response.json(uploaded)));
    await pass(messageWait);
    expect(calls).toHaveLength(1);
    expect(pending()).toBeNull();
    expect(notices).toEqual([]);
    expect(textarea().value).toBe("Bring a bowl");
  });

  it("says the message may still appear after Discard while the message itself waits", async () => {
    stubFetch((url) => url.endsWith("/photos") ? Promise.resolve(Response.json(uploaded)) : never());
    await show();
    await sendPhoto();
    await pass(messageWait);
    await press("Discard");
    expect(notices).toEqual(["Discarded, but the message may still appear."]);
  });

  it("returns the caption and photo to the composer when the retry is refused", async () => {
    let uploads = 0;
    stubFetch(() => ++uploads === 1 ? never() : Promise.resolve(Response.json({ code: "CHAT_PHOTOS_DISABLED" }, { status: 404 })));
    await show();
    await sendPhoto();
    await pass(uploadWait);
    await press("Retry");
    expect(pending()).toBeNull();
    expect(container.querySelector(".chat-composer [role=alert]")?.textContent).toBe("Photos are turned off in Community Chat.");
    expect(textarea().value).toBe("Soup night\nBring a bowl");
    expect(container.querySelector(".chat-photo-draft")).not.toBeNull();
  });

  it("keeps the caption and photo in the row when the refusal comes after the member left, and explains it on a retry", async () => {
    const first = Promise.withResolvers<Response>();
    const refusal = () => Response.json({ code: "INVALID_CHAT_PHOTO" }, { status: 400 });
    let uploads = 0;
    stubFetch(() => ++uploads === 1 ? first.promise : Promise.resolve(refusal()));
    await show();
    await sendPhoto();
    await show("community", "second");
    await interact(() => first.resolve(refusal()));
    await pass(0);
    expect(pending()?.textContent).toContain("Soup night");
    expect(pending()?.textContent).toContain("Failed to send");
    await press("Retry");
    expect(pending()).toBeNull();
    expect(container.querySelector(".chat-composer [role=alert]")?.textContent).toContain("We couldn’t use this photo.");
    expect(textarea().value).toBe("Soup night\nBring a bowl");
  });

  it.each([
    { photo: { width: 400, height: 300 }, settled: true },
    { photo: { width: 300, height: 400 }, settled: false },
  ])("settles when the same photo arrives live, and not for another one ($photo.width wide)", async ({ photo, settled }) => {
    stubFetch((url) => url.endsWith("/photos") ? Promise.resolve(Response.json(uploaded)) : url.includes("/changes") ? Promise.resolve(Response.json({
      changes: [{ cursor: 8, kind: "created", message: { ...mine(), photo } }], nextCursor: 8, capturedCursor: 8, hasMore: false, feedHead: 5, resetRequired: false,
    })) : never());
    await show();
    await sendPhoto();
    await interact(wake);
    await pass(0);
    expect(container.querySelectorAll("button.chat-photo")).toHaveLength(1);
    expect(pending() === null).toBe(settled);
  });
});
