import { describe, expect, it } from "vitest";
import { createOperationHeader } from "@folkstead/contracts/create-operation";
import { button, container, element, first, interact, mockApi, sharedTopic, visit, write } from "../../journey-harness";

const threads = "/api/communities/" + first.id + "/threads";
const topic = "/api/communities/" + first.id + "/threads/" + sharedTopic.id;
const photoId = "5f0f6d0e-2c5f-4a7c-9e4e-0a1b2c3d4e5f";
const stored = { id: photoId, width: 400, height: 300 };
const person = { authorDisplayName: "Another member", mentions: [], mentionsYou: false, createdAt: "2026-12-12T00:00:00Z" };
const row = { ...person, id: "cf4da075-af79-4923-8ec8-8e91b53ea70b", title: "Garden day", body: "", photo: { width: 400, height: 300 }, replyCount: 0, lastActivityAt: "2026-12-12T00:00:00Z" };

type Call = { url: string; method: string; headers: Headers; body: unknown };

/** Serves the Discussions list and thread, and records what the page sends. */
function serve(options: {
  listPhotos: boolean; topicPhotos?: boolean; items?: unknown[]; replies?: unknown[]; topicPhoto?: { width: number; height: number } | null;
  upload?: (calls: Call[]) => Response; create?: (call: Call, calls: Call[]) => Response;
}) {
  const calls: Call[] = [];
  mockApi((url, init) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    const call: Call = { url, method: init?.method ?? "GET", headers: new Headers(init?.headers), body: typeof init?.body === "string" ? JSON.parse(init.body) as unknown : init?.body };
    if (call.method !== "GET") calls.push(call);
    if (call.method === "POST" && url === threads + "/photos") return options.upload?.(calls) ?? Response.json(stored, { status: 201 });
    if (call.method === "POST") return options.create?.(call, calls) ?? Response.json({ ...row, body: "Posted" }, { status: 201 });
    if (url === topic) return Response.json({ ...sharedTopic, body: "", photo: options.topicPhoto ?? null, photosEnabled: options.topicPhotos ?? options.listPhotos });
    if (url === topic + "/replies") return Response.json({ items: options.replies ?? [], nextCursor: null });
    return Response.json({ items: options.items ?? [], nextCursor: null, photosEnabled: options.listPhotos });
  });
  return calls;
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
const submitForm = (form = "form") => interact(() => element(form, HTMLFormElement).dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
const alerts = () => Array.from(container.querySelectorAll("[role=alert]"), (alert) => alert.textContent);
const settle = () => interact(() => undefined);
const textarea = () => element("[name=body]", HTMLTextAreaElement);

describe("a new discussion with a photo", () => {
  it("offers Add a photo only while the viewer may add a photo", async () => {
    serve({ listPhotos: true });
    await visit("/c/sunday-table/conversations");
    expect(button("Add a photo")).toBeDefined();
    expect(container.querySelector<HTMLInputElement>("input[type=file]")?.accept).toBe("image/*");
  });

  it("offers nothing when photos are off", async () => {
    serve({ listPhotos: false });
    await visit("/c/sunday-table/conversations");
    expect(button("Add a photo")).toBeUndefined();
    expect(container.querySelector("input[type=file]")).toBeNull();
  });

  it("previews the photo with Remove photo, makes the message optional, and puts Add a photo back when removed", async () => {
    serve({ listPhotos: true });
    await visit("/c/sunday-table/conversations");
    expect(textarea().required).toBe(true);
    await choose(photoFile());
    expect(container.querySelector(".chat-photo-draft")?.textContent).toContain("Photo");
    expect(container.querySelector("[role=status].sr-only")?.textContent).toBe("Photo attached.");
    expect(button("Add a photo")).toBeUndefined();
    expect(textarea().required).toBe(false);
    expect(container.textContent).toContain("Your message (optional)");
    await interact(() => button("Remove photo")?.click());
    expect(container.querySelector(".chat-photo-draft")).toBeNull();
    expect(button("Add a photo")).toBeDefined();
    expect(textarea().required).toBe(true);
  });

  it.each([
    ["a photo over 8 MB", () => photoFile("image/jpeg", 8 * 1024 * 1024 + 1), "This photo is too large. Choose one under 8 MB."],
    ["a file that is not an image", () => photoFile("application/pdf"), "This file is not a photo. Choose a JPEG, PNG, or WebP image."],
  ])("says why %s cannot be used and keeps the text", async (_name, file, message) => {
    serve({ listPhotos: true });
    await visit("/c/sunday-table/conversations");
    await interact(() => write("[name=body]", "Keep this"));
    await choose(file());
    expect(alerts()).toContain(message);
    expect(container.querySelector(".chat-photo-draft")).toBeNull();
    expect(textarea().value).toBe("Keep this");
  });

  it("attaches a pasted image and ignores pasted text", async () => {
    serve({ listPhotos: true });
    await visit("/c/sunday-table/conversations");
    const text = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(text, "clipboardData", { value: { files: [] } });
    await interact(() => { textarea().dispatchEvent(text); });
    expect(text.defaultPrevented).toBe(false);
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(paste, "clipboardData", { value: { files: [photoFile("image/png")] } });
    await interact(() => { textarea().dispatchEvent(paste); });
    expect(paste.defaultPrevented).toBe(true);
    expect(container.querySelector(".chat-photo-draft")).not.toBeNull();
  });

  it("uploads the photo once under its own key and posts the topic with its id, without any text", async () => {
    const calls = serve({ listPhotos: true });
    await visit("/c/sunday-table/conversations");
    await interact(() => write("[name=title]", "Garden day"));
    await choose(photoFile());
    await submitForm();
    const [upload, create] = calls;
    expect(upload?.url).toBe(threads + "/photos");
    expect(upload?.body).toBeInstanceOf(File);
    expect(upload?.headers.get("content-type")).toBe("image/jpeg");
    expect(upload?.headers.get("idempotency-key")).toMatch(/^[0-9a-f-]{36}$/);
    expect(create?.url).toBe(threads);
    expect(create?.body).toEqual({ title: "Garden day", body: "", photoId });
    expect(container.querySelector(".toast")?.textContent).toBe("Discussion posted.");
    expect(container.querySelector(".chat-photo-draft")).toBeNull();
  });

  it("retries a failed post with the same upload and the same operation key", async () => {
    let attempts = 0;
    const calls = serve({ listPhotos: true, create: () => (++attempts === 1 ? new Response(null, { status: 500 }) : Response.json({ ...row, body: "" }, { status: 201 })) });
    await visit("/c/sunday-table/conversations");
    await interact(() => write("[name=title]", "Garden day"));
    await choose(photoFile());
    await submitForm();
    expect(container.querySelector(".chat-photo-draft")).not.toBeNull();
    expect(container.querySelector("form [role=alert]")).not.toBeNull();
    await submitForm();
    const creates = calls.filter((call) => call.url === threads);
    expect(calls.filter((call) => call.url === threads + "/photos")).toHaveLength(1);
    expect(creates).toHaveLength(2);
    expect(creates[1]?.headers.get(createOperationHeader)).toBe(creates[0]?.headers.get(createOperationHeader));
    expect(creates[1]?.body).toEqual(creates[0]?.body);
    expect(container.querySelector(".toast")?.textContent).toBe("Discussion posted.");
  });

  it("uploads again under a new key when the server no longer knows the stored photo", async () => {
    let attempts = 0;
    const calls = serve({
      listPhotos: true,
      create: () => (++attempts === 1 ? Response.json({ code: "CHAT_PHOTO_NOT_FOUND" }, { status: 404 }) : Response.json({ ...row, body: "" }, { status: 201 })),
    });
    await visit("/c/sunday-table/conversations");
    await interact(() => write("[name=title]", "Garden day"));
    await choose(photoFile());
    await submitForm();
    expect(alerts()).toContain("We couldn’t send this photo. Add it again.");
    await submitForm();
    const uploads = calls.filter((call) => call.url === threads + "/photos");
    expect(uploads).toHaveLength(2);
    expect(uploads[1]?.headers.get("idempotency-key")).not.toBe(uploads[0]?.headers.get("idempotency-key"));
    expect(container.querySelector(".toast")?.textContent).toBe("Discussion posted.");
    expect(container.textContent).not.toContain("Add it again.");
  });

  it("clears an earlier refusal once the retried post succeeds", async () => {
    let uploads = 0;
    serve({ listPhotos: true, upload: () => (++uploads === 1 ? Response.json({ code: "CHAT_PHOTO_RATE_LIMITED" }, { status: 429 }) : Response.json(stored, { status: 201 })) });
    await visit("/c/sunday-table/conversations");
    await interact(() => write("[name=title]", "Garden day"));
    await choose(photoFile());
    await submitForm();
    expect(alerts()).toContain("You can send 30 photos an hour. Try again later.");
    await submitForm();
    expect(container.querySelector(".toast")?.textContent).toBe("Discussion posted.");
    expect(container.textContent).not.toContain("You can send 30 photos an hour.");
    expect(alerts().filter((alert) => alert)).toEqual([]);
  });

  it("hides Add a photo and says why when the owner turns photos off, keeping the text", async () => {
    serve({ listPhotos: true, upload: () => Response.json({ code: "CHAT_PHOTOS_DISABLED" }, { status: 404 }) });
    await visit("/c/sunday-table/conversations");
    await interact(() => write("[name=title]", "Garden day"));
    await interact(() => write("[name=body]", "Come along"));
    await choose(photoFile());
    await submitForm();
    expect(alerts()).toContain("Photos are turned off in Discussions.");
    expect(textarea().value).toBe("Come along");
    await interact(() => button("Remove photo")?.click());
    expect(button("Add a photo")).toBeUndefined();
    expect(container.querySelector("input[type=file]")).toBeNull();
    expect(textarea().value).toBe("Come along");
  });

  it("hides Add a photo and says why when the owner turns photos off before the topic is posted, keeping the text", async () => {
    serve({ listPhotos: true, create: () => Response.json({ code: "CHAT_PHOTOS_DISABLED" }, { status: 404 }) });
    await visit("/c/sunday-table/conversations");
    await interact(() => write("[name=title]", "Garden day"));
    await interact(() => write("[name=body]", "Come along"));
    await choose(photoFile());
    await submitForm();
    expect(alerts()).toContain("Photos are turned off in Discussions.");
    expect(textarea().value).toBe("Come along");
    expect(container.querySelector(".chat-photo-draft")).not.toBeNull();
    await interact(() => button("Remove photo")?.click());
    expect(button("Add a photo")).toBeUndefined();
    expect(container.querySelector("input[type=file]")).toBeNull();
  });

  it("asks for a message or a photo when neither is given", async () => {
    serve({ listPhotos: true });
    await visit("/c/sunday-table/conversations");
    await interact(() => write("[name=title]", "Garden day"));
    await submitForm();
    expect(container.textContent).toContain("Enter a message or add a photo.");
  });

  it("shows a photo-only topic in the list as Photo", async () => {
    serve({ listPhotos: false, items: [row] });
    await visit("/c/sunday-table/conversations");
    expect(container.querySelector(".discussion-excerpt")?.textContent).toBe("Photo");
  });
});

describe("a discussion's photos", () => {
  const reply = { ...person, id: "b5916d35-6b75-42d8-8ce1-4093199c12d9", body: "Here it is", photo: { width: 400, height: 300 } };

  it("shows the topic photo and each reply photo below the text, and opens one full size with Save", async () => {
    serve({ listPhotos: false, topicPhoto: { width: 640, height: 480 }, replies: [reply] });
    await visit("/c/sunday-table/conversations/" + sharedTopic.id);
    const photos = Array.from(container.querySelectorAll<HTMLButtonElement>("button.chat-photo"));
    expect(photos.map((photo) => photo.querySelector("img")?.getAttribute("src"))).toEqual([topic + "/photo", topic + "/replies/" + reply.id + "/photo"]);
    expect(photos[1]?.getAttribute("aria-label")).toBe("Photo from Another member: Here it is. Open full size");
    expect(photos[1]?.previousElementSibling?.textContent).toBe("Here it is");
    photos[1]?.focus();
    await interact(() => photos[1]?.click());
    const viewer = element("dialog.chat-photo-viewer", HTMLDialogElement);
    expect(viewer.open).toBe(true);
    expect(viewer.querySelector("a[download]")?.getAttribute("href")).toBe(topic + "/replies/" + reply.id + "/photo");
    expect(viewer.querySelector(".chat-photo-caption")?.textContent).toBe("Here it is");
    await interact(() => Array.from(viewer.querySelectorAll("button")).find((item) => item.textContent === "Close")?.click());
    expect(container.querySelector("dialog.chat-photo-viewer")).toBeNull();
    expect(document.activeElement).toBe(photos[1]);
  });
});

describe("a reply with a photo", () => {
  it("offers Add a photo only while the viewer may add a photo", async () => {
    serve({ listPhotos: false, topicPhotos: false });
    await visit("/c/sunday-table/conversations/" + sharedTopic.id);
    expect(button("Add a photo")).toBeUndefined();
    expect(container.querySelector("input[type=file]")).toBeNull();
  });

  it("attaches a photo, removes it, then uploads and posts the reply with its id and no text", async () => {
    const calls = serve({ listPhotos: true, create: () => Response.json({ ...person, id: "b5916d35-6b75-42d8-8ce1-4093199c12d9", body: "", photo: { width: 400, height: 300 } }, { status: 201 }) });
    await visit("/c/sunday-table/conversations/" + sharedTopic.id);
    await choose(photoFile());
    expect(textarea().required).toBe(false);
    expect(container.textContent).toContain("Reply to this discussion (optional)");
    await interact(() => button("Remove photo")?.click());
    expect(container.querySelector(".chat-photo-draft")).toBeNull();
    await choose(photoFile("image/webp"));
    await submitForm("form.reply-form");
    const [upload, create] = calls;
    expect(upload?.url).toBe(threads + "/photos");
    expect(upload?.headers.get("content-type")).toBe("image/webp");
    expect(create?.url).toBe(topic + "/replies");
    expect(create?.body).toEqual({ body: "", photoId });
    expect(container.querySelector(".toast")?.textContent).toBe("Reply posted.");
    await settle();
    expect(container.querySelector(".chat-photo-draft")).toBeNull();
  });

  it("keeps the text and photo when the upload fails, and sends the same upload on retry", async () => {
    let attempts = 0;
    const calls = serve({ listPhotos: true, create: () => (++attempts === 1 ? new Response(null, { status: 500 }) : Response.json({ ...person, id: "b5916d35-6b75-42d8-8ce1-4093199c12d9", body: "Nice", photo: null }, { status: 201 })) });
    await visit("/c/sunday-table/conversations/" + sharedTopic.id);
    await interact(() => write("[name=body]", "Nice"));
    await choose(photoFile());
    await submitForm("form.reply-form");
    expect(textarea().value).toBe("Nice");
    expect(container.querySelector(".chat-photo-draft")).not.toBeNull();
    await submitForm("form.reply-form");
    expect(calls.filter((call) => call.url === threads + "/photos")).toHaveLength(1);
    const creates = calls.filter((call) => call.url === topic + "/replies");
    expect(creates.map((call) => call.headers.get(createOperationHeader))).toEqual([creates[0]?.headers.get(createOperationHeader), creates[0]?.headers.get(createOperationHeader)]);
    expect(creates[1]?.body).toEqual({ body: "Nice", photoId });
  });

  it("hides Add a photo and says why when photos were turned off, keeping the reply text", async () => {
    serve({ listPhotos: true, upload: () => Response.json({ code: "CHAT_PHOTOS_DISABLED" }, { status: 404 }) });
    await visit("/c/sunday-table/conversations/" + sharedTopic.id);
    await interact(() => write("[name=body]", "Nice"));
    await choose(photoFile());
    await submitForm("form.reply-form");
    expect(alerts()).toContain("Photos are turned off in Discussions.");
    expect(textarea().value).toBe("Nice");
    await interact(() => button("Remove photo")?.click());
    expect(button("Add a photo")).toBeUndefined();
  });

  it("hides Add a photo and says why when photos were turned off before the reply is posted, keeping the reply text", async () => {
    serve({ listPhotos: true, create: () => Response.json({ code: "CHAT_PHOTOS_DISABLED" }, { status: 404 }) });
    await visit("/c/sunday-table/conversations/" + sharedTopic.id);
    await interact(() => write("[name=body]", "Nice"));
    await choose(photoFile());
    await submitForm("form.reply-form");
    expect(alerts()).toContain("Photos are turned off in Discussions.");
    expect(textarea().value).toBe("Nice");
    expect(container.querySelector(".chat-photo-draft")).not.toBeNull();
    await interact(() => button("Remove photo")?.click());
    expect(button("Add a photo")).toBeUndefined();
  });
});
