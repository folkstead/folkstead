import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NoticeContext } from "#platform/web";
import { ProfilePhotoEditor } from "./profile-photo-editor";

const communityId = "10000000-0000-4000-8000-000000000001";
const membershipId = "10000000-0000-4000-8000-000000000002";
const path = "/api/communities/" + communityId + "/members/me/photo";
const photoUrl = (version: string) => "/api/communities/" + communityId + "/members/" + membershipId + "/photo?v=" + version;
const first = "0123456789abcdef";
const second = "fedcba9876543210";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const notices: string[] = [];
const revoked: string[] = [];
const changed = vi.fn();
const denied = vi.fn();

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  notices.length = 0;
  revoked.length = 0;
  changed.mockReset();
  denied.mockReset();
  // jsdom has no modal dialog or object URLs.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute("open"); };
  URL.createObjectURL = () => "blob:photo";
  URL.revokeObjectURL = (url) => { revoked.push(url); };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const render = (photoVersion: string | null) => act(() => root.render(
  <NoticeContext.Provider value={(message) => { notices.push(message); }}>
    <ProfilePhotoEditor communityId={communityId} membershipId={membershipId} displayName="Rae" photoVersion={photoVersion}
      onChanged={changed} onAccessDenied={denied} />
  </NoticeContext.Provider>,
));
const flush = () => act(() => Promise.resolve());
function button(label: string) {
  const control = [...document.querySelectorAll("button")].find((element) => element.textContent === label);
  if (!control) throw new Error("Missing button " + label);
  return control;
}
const click = (label: string) => act(async () => { button(label).click(); await Promise.resolve(); });
const dialog = () => document.querySelector("dialog");
const chosen = (file: File) => {
  const input = container.querySelector<HTMLInputElement>("input[type=file]");
  if (!input) throw new Error("Missing file input");
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  return act(() => { input.dispatchEvent(new Event("change", { bubbles: true })); });
};
const photo = (type = "image/jpeg", size = 10) => new File([new Uint8Array(size)], "me.jpg", { type });
function setRange(label: string, value: number) {
  const input = [...document.querySelectorAll("label")].find((element) => element.textContent?.startsWith(label))?.querySelector("input");
  if (!input) throw new Error("Missing slider " + label);
  act(() => {
    // Setting the number bypasses the value tracker React keeps on the input, so React sees a change.
    input.valueAsNumber = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function loaded(width: number, height: number) {
  const image = dialog()?.querySelector("img");
  if (!image) throw new Error("Missing preview");
  Object.defineProperty(image, "naturalWidth", { value: width, configurable: true });
  Object.defineProperty(image, "naturalHeight", { value: height, configurable: true });
  act(() => { image.dispatchEvent(new Event("load")); });
}
const upload = (answer: () => Response | Promise<Response>) => {
  const fetcher = vi.fn<typeof fetch>(() => Promise.resolve(answer()));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
};
const header = (init: RequestInit | undefined, name: string) => new Headers(init?.headers).get(name);

it("adds a photo: choose, adjust the crop, save with the crop in the query, then show the new photo and confirm", async () => {
  const fetcher = upload(() => Response.json({ photoVersion: first }));
  render(null);
  expect(container.querySelector(".avatar--lg")?.textContent).toBe("R");
  expect(container.querySelector("[role=group]")?.getAttribute("aria-labelledby")).toBe("profile-photo-heading");
  expect(container.querySelector("#profile-photo-heading")?.textContent).toBe("Profile Photo");
  expect(container.querySelector("button")?.textContent).toBe("Add photo");
  expect(container.textContent).not.toContain("Remove photo");

  const file = photo("image/png");
  chosen(file);
  expect(dialog()?.hasAttribute("open")).toBe(true);
  expect(button("Save photo").disabled).toBe(true);
  loaded(2000, 1000);
  expect(button("Save photo").disabled).toBe(false);
  setRange("Zoom", 2);
  setRange("Horizontal position", 100);
  setRange("Vertical position", 0);
  await click("Save photo");
  await flush();

  expect(fetcher).toHaveBeenCalledTimes(1);
  const [url, init] = fetcher.mock.calls[0] ?? [];
  expect(url).toBe(path + "?x=0.75000&y=0.00000&size=0.50000");
  expect(init?.method).toBe("PUT");
  expect(init?.body).toBe(file);
  expect(header(init, "content-type")).toBe("image/png");
  expect(header(init, "idempotency-key")).toMatch(/[0-9a-f-]{36}/);
  expect(dialog()).toBeNull();
  expect(revoked).toEqual(["blob:photo"]);
  expect(notices).toEqual(["Profile photo saved."]);
  expect(changed).toHaveBeenCalledTimes(1);
  expect(container.querySelector(".avatar--lg img")?.getAttribute("src")).toBe(photoUrl(first));
  expect(container.querySelector("button")?.textContent).toBe("Change photo");
  expect(container.textContent).toContain("Remove photo");
});

it("centres the crop by default and keeps the square inside a portrait image", async () => {
  const fetcher = upload(() => Response.json({ photoVersion: first }));
  render(null);
  chosen(photo());
  loaded(1000, 2000);
  const sliders = [...document.querySelectorAll<HTMLInputElement>(".photo-slider input")];
  expect(sliders.map((slider) => slider.disabled)).toEqual([false, true, false]);
  await click("Save photo");
  expect(fetcher.mock.calls[0]?.[0]).toBe(path + "?x=0.00000&y=0.25000&size=1.00000");
});

it("replaces a photo, then removes it and shows the initial with a confirmation", async () => {
  const fetcher = upload(() => Response.json({ photoVersion: second }));
  render(first);
  expect(container.querySelector(".avatar--lg img")?.getAttribute("src")).toBe(photoUrl(first));
  chosen(photo("image/webp"));
  loaded(800, 800);
  await click("Save photo");
  await flush();
  expect(fetcher.mock.calls[0]?.[0]).toBe(path + "?x=0.00000&y=0.00000&size=1.00000");
  expect(container.querySelector(".avatar--lg img")?.getAttribute("src")).toBe(photoUrl(second));

  fetcher.mockImplementation(() => Promise.resolve(new Response(null, { status: 204 })));
  await click("Remove photo");
  await flush();
  expect(fetcher.mock.calls[1]).toEqual([path, { method: "DELETE" }]);
  expect(container.querySelector(".avatar--lg img")).toBeNull();
  expect(container.querySelector(".avatar--lg")?.textContent).toBe("R");
  expect(container.querySelector("button")?.textContent).toBe("Add photo");
  expect(notices).toEqual(["Profile photo saved.", "Profile photo removed."]);
  expect(changed).toHaveBeenCalledTimes(2);
});

it("keeps the photo and shows an inline error when removing fails", async () => {
  upload(() => new Response(null, { status: 500 }));
  render(first);
  await click("Remove photo");
  await flush();
  expect(container.querySelector('[role="alert"]')?.textContent).toBe("We couldn’t remove your photo. Please try again.");
  expect(container.querySelector(".avatar--lg img")).not.toBeNull();
  expect(notices).toEqual([]);
});

it("refuses a file of the wrong type or over 8 MB before any request", () => {
  const fetcher = upload(() => Response.json({ photoVersion: first }));
  render(null);
  chosen(photo("image/gif"));
  expect(container.querySelector('[role="alert"]')?.textContent).toBe("This file is not a photo. Choose a JPEG, PNG, or WebP image.");
  expect(dialog()).toBeNull();
  chosen(photo("image/jpeg", 8 * 1024 * 1024 + 1));
  expect(container.querySelector('[role="alert"]')?.textContent).toBe("This photo is too large. Choose one under 8 MB.");
  expect(dialog()).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
  chosen(photo());
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(dialog()).not.toBeNull();
});

it("keeps the dialog open with an inline error after a failed upload and retries under the same key", async () => {
  let attempts = 0;
  const fetcher = upload(() => ++attempts === 1 ? new Response(null, { status: 503 }) : Response.json({ photoVersion: first }));
  render(null);
  chosen(photo());
  loaded(1000, 1000);
  await click("Save photo");
  await flush();
  expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe("We couldn’t save your photo. Please try again.");
  expect(notices).toEqual([]);
  expect(button("Cancel").disabled).toBe(false);

  await click("Save photo");
  await flush();
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(header(fetcher.mock.calls[1]?.[1], "idempotency-key")).toBe(header(fetcher.mock.calls[0]?.[1], "idempotency-key"));
  expect(dialog()).toBeNull();
  expect(notices).toEqual(["Profile photo saved."]);
});

it("uses a new key when the crop changes after a failure, and shows the server's size refusal", async () => {
  let attempts = 0;
  const fetcher = upload(() => ++attempts === 1 ? new Response(null, { status: 503 }) : Response.json({ code: "X" }, { status: 413 }));
  render(null);
  chosen(photo());
  loaded(1000, 1000);
  await click("Save photo");
  await flush();
  setRange("Zoom", 2);
  await click("Save photo");
  await flush();
  expect(header(fetcher.mock.calls[1]?.[1], "idempotency-key")).not.toBe(header(fetcher.mock.calls[0]?.[1], "idempotency-key"));
  expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe("This photo is too large. Choose one under 8 MB.");
});

it("cancels without uploading and releases the preview", async () => {
  const fetcher = upload(() => Response.json({ photoVersion: first }));
  render(null);
  chosen(photo());
  loaded(1000, 1000);
  await click("Cancel");
  expect(dialog()).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
  expect(revoked).toEqual(["blob:photo"]);
  expect(notices).toEqual([]);
});

it("moves the crop by dragging the frame", async () => {
  const fetcher = upload(() => Response.json({ photoVersion: first }));
  render(null);
  chosen(photo());
  loaded(2000, 1000);
  setRange("Zoom", 2);
  const frame = dialog()?.querySelector<HTMLElement>(".photo-crop-frame");
  if (!frame) throw new Error("Missing frame");
  frame.getBoundingClientRect = () => new DOMRect(0, 0, 200, 200);
  const press = (type: string, x: number) => act(() => {
    const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: 0 });
    Object.defineProperty(event, "pointerId", { value: 1 });
    frame.dispatchEvent(event);
  });
  press("pointerdown", 100);
  // Dragging the photo 100px right (half the frame) moves the crop square left by half its width.
  press("pointermove", 200);
  press("pointerup", 200);
  await click("Save photo");
  // Size 0.5 of 1000px = 500px square; half of it is 250px = 0.125 of the 2000px width; from 0.375 that is 0.25.
  expect(fetcher.mock.calls[0]?.[0]).toBe(path + "?x=0.25000&y=0.25000&size=0.50000");
});
