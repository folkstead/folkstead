// jsdom has no modal dialog. This mirrors what the app relies on: showModal opens and focuses, close closes and fires `close`.
HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
  this.setAttribute("open", "");
  this.querySelector("button")?.focus();
};
HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
  this.removeAttribute("open");
  this.dispatchEvent(new Event("close"));
};

// Remembered skeleton row counts are app memory; every test starts as a first visit.
import { beforeEach } from "vitest";
import { clearListMemory } from "./list-memory";

beforeEach(clearListMemory);
