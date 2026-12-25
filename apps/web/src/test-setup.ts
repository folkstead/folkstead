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
import { beforeAll, beforeEach, vi } from "vitest";
import type * as Platform from "#platform/web";
// The platform library loads inside the hook, after the spec has registered its mocks of the library's own modules.
beforeEach(async () => {
  const { clearListMemory } = await vi.importActual<typeof Platform>("#platform/web");
  clearListMemory();
});

// Areas' pages, frame parts, Home cards, and profile settings download on demand. The browser fetches one in a moment; a spec here would
// otherwise wait several turns of the event loop for each, which `act` does not wait for. So every spec file starts
// with them in the module cache, as a browser has them after their first download. Specs that need a download to be
// slow or to fail replace the area's `load` with a spy.
beforeAll(async () => {
  const modules = import.meta.glob([
    "../../../libs/*/web/src/*-pages.tsx", "../../../libs/*/web/src/*-home.tsx", "../../../libs/chat/web/src/chat-frame.tsx",
    "../../../libs/chat/web/src/direct-messages.tsx", "../../../libs/meetups/web/src/attendance-privacy.tsx", "./routes/staff-*.tsx", "./routes/setup.tsx",
    "../../../libs/members/web/src/account-details.tsx", "./setup/start-from-details.tsx",
    "../../../libs/profile-dates/web/src/required-profile.tsx", "../../../libs/usual-times/web/src/available-to-call.tsx",
  ]);
  await Promise.all(Object.values(modules).map((load) => load()));
});
