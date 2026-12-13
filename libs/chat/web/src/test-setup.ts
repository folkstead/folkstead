// jsdom has no modal dialog. This mirrors what the photo viewer and sender card rely on: showModal opens and focuses, close closes and fires `close`.
HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
  this.setAttribute("open", "");
  this.querySelector("button")?.focus();
};
HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
  this.removeAttribute("open");
  this.dispatchEvent(new Event("close"));
};

// Remembered skeleton row counts are app memory; every test starts as a first visit.
import { beforeEach, vi } from "vitest";
import type * as Platform from "#platform/web";
// The platform library loads inside the hook, after the spec has registered its mocks of the library's own modules.
beforeEach(async () => {
  const { clearListMemory } = await vi.importActual<typeof Platform>("#platform/web");
  clearListMemory();
});
