import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createOperationHeader } from "@folkstead/contracts/create-operation";
import { meetupRsvpSchema } from "@folkstead/contracts/meetup";
import type { MeetupDetail, MeetupRsvp } from "@folkstead/contracts/meetup";
import { NoticeContext } from "#platform/web";
import { ReplyControl } from "./reply-control";

const community = { id: "635e6d96-edfa-417a-976d-5e7df718e19f", slug: "sunday-table" };
const meetup: MeetupDetail = {
  id: "0e7a4c1f-6a63-4f7e-9d0e-2b1d8a3c5f10", title: "Recipe exchange", description: "", location: "Library", meetingUrl: "", arrivalNote: "", status: "proposed", mode: "in-person",
  startAt: "2040-06-15T17:00:00.000Z", planningZone: "UTC", durationMinutes: 60, organizerDisplayName: "Olive",
  version: 1, proposalRevision: 1, counts: { yes: 0, maybe: 0, no: 0 }, attendees: [], awaitingReplyCount: null, declineReasons: null,
  ownRsvp: { answer: null, participationMode: null, declineReason: null, version: 0 },
  ownAttendanceShown: true,
  canEdit: false, canReschedule: false, canConfirm: false, canCancel: false, canRsvp: true, canJoin: false, feedback: null,
};
const hybrid: Partial<MeetupDetail> = { mode: "hybrid", meetingUrl: "https://meet.example.test/room" };
const changed = "This meetup changed. Check the details, then reply.";
const unsure = "Your reply may not have been saved.";
const labels = { time: "The time doesn’t work", place: "The place doesn’t work", "not-this-time": "Not for me this time" } as const;

interface Sent { path: string; key: string | null; body: MeetupRsvp }

const notice = vi.fn<(message: string) => void>();
/** What the toast says now. An empty notice takes it away. */
let toast = "";
const onClosed = vi.fn<() => void>();
const onDenied = vi.fn<() => Promise<void>>();
const onAnswered = vi.fn<() => void>();
const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;
let server: MeetupDetail;
/** Every reply sent, whatever became of it. */
let sent: Sent[];
/** The replies the server stored. */
let stored: number;
let done: Map<string, string>;
/** What happens to the next requests, in order: the server never sees it, or its answer is lost. */
let trouble: ("unsent" | "lost" | "fails")[];
let readTrouble: number[];
let hold: Promise<void> | undefined;
let refresh: (next: MeetupDetail) => void;

/** Keeps the rules of the real endpoint: one reply per key, and nothing saved against an older proposal or reply. */
async function put(path: string, init: RequestInit) {
  const key = new Headers(init.headers).get(createOperationHeader);
  const body = meetupRsvpSchema.parse(JSON.parse(typeof init.body === "string" ? init.body : "null"));
  sent.push({ path, key, body });
  const problem = trouble.shift();
  await hold;
  if (problem === "unsent") throw new TypeError("Failed to fetch");
  if (problem === "fails") return Response.json({}, { status: 503 });
  const repeated = done.get(key ?? "");
  if (repeated === undefined) {
    if (!server.canRsvp) return Response.json({ code: "MEETUP_ACTION_UNAVAILABLE" }, { status: 409 });
    if (body.proposalRevision !== server.proposalRevision || body.expectedRsvpVersion !== server.ownRsvp.version) {
      return Response.json({ code: "MEETUP_STALE" }, { status: 409 });
    }
    stored += 1;
    done.set(key ?? "", server.id);
    const { nameSharing } = server.ownRsvp;
    server = { ...server, ownRsvp: {
      answer: body.answer, participationMode: body.participationMode, declineReason: body.declineReason, version: server.ownRsvp.version + 1,
      ...(nameSharing ? { nameSharing: { ...nameSharing, shared: !!body.shareNameWith } } : {}),
    } };
  }
  if (problem === "lost") throw new TypeError("Failed to fetch");
  return Response.json({ id: repeated ?? server.id });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.open = false; };
  document.body.append(container);
  root = createRoot(container);
  sent = [];
  stored = 0;
  done = new Map();
  trouble = [];
  readTrouble = [];
  hold = undefined;
  onDenied.mockResolvedValue(undefined);
  vi.stubGlobal("fetch", vi.fn<typeof fetch>((input, init) => {
    const path = typeof input === "string" ? input : "";
    if (init?.method === "PUT") return put(path, init);
    const status = readTrouble.shift();
    return Promise.resolve(status === undefined ? Response.json(server) : Response.json({}, { status }));
  }));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

async function show(detail: Partial<MeetupDetail> = {}, namesOn = true, compact = false) {
  server = { ...meetup, ...detail };
  const initial = server;
  function Page() {
    const [shown, setShown] = useState(initial);
    refresh = setShown;
    return <NoticeContext.Provider value={(message) => {
      toast = message;
      if (message) notice(message);
    }}>
      <main>
        <h1 tabIndex={-1}>Chat</h1>
        <a href="#elsewhere">Elsewhere</a>
        <ReplyControl meetup={shown} community={community} namesOn={namesOn} onRead={setShown} onDenied={onDenied} onClosed={onClosed} onAnswered={onAnswered}
          compact={compact ? { title: meetup.title, othersGoing: 0 } : undefined} />
      </main>
    </NoticeContext.Provider>;
  }
  const route = createRootRoute();
  const page = createRoute({ getParentRoute: () => route, path: "/", component: Page });
  const profile = createRoute({ getParentRoute: () => route, path: "/c/$slug/profile", component: () => null });
  const router = createRouter({ routeTree: route.addChildren([page, profile]), history: createMemoryHistory() });
  await act(async () => { root.render(<RouterProvider router={router} />); await Promise.resolve(); });
}

const text = () => container.textContent ?? "";
const controls = () => [...container.querySelectorAll("button")];
const button = (label: string) => controls().find((item) => (item.getAttribute("aria-label") ?? item.textContent) === label);
const blocked = (label: string) => button(label)?.disabled === true || button(label)?.getAttribute("aria-disabled") === "true";
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
async function tap(label: string) {
  const control = button(label);
  if (!control) throw new Error("Missing button: " + label);
  await act(async () => {
    control.focus();
    control.click();
    await settled();
    await settled();
  });
}
const choose = (mode: string) => act(() => container.querySelector<HTMLInputElement>(`dialog input[value="${mode}"]`)?.click());
const dialog = () => [...container.querySelectorAll("dialog")].at(-1) ?? null;
const focused = () => document.activeElement?.textContent;
const offered = () => Object.values(labels).filter((label) => button(label));

it.each([false, true])("shows neutral unanswered choices and identifies a saved choice (compact: %s)", async (compact) => {
  await show({}, false, compact);
  expect(text()).toContain("Can you make it?");
  expect(text()).not.toContain("Awaiting your reply");
  for (const label of ["Yes", "Maybe", "No"]) {
    expect(button(label)?.classList.contains("button--secondary")).toBe(true);
    expect(button(label)?.hasAttribute("aria-pressed")).toBe(false);
  }
  await tap("Maybe");
  expect(text()).toContain("You said maybe");
  await tap("Change");
  expect(text()).toContain("Saved reply: Maybe");
  expect(button("Maybe")?.getAttribute("aria-pressed")).toBe("true");
  expect(button("Yes")?.getAttribute("aria-pressed")).toBe("false");
  expect(button("No")?.getAttribute("aria-pressed")).toBe("false");
});

describe("compact replies", () => {
  const yes = { answer: "yes", participationMode: "in-person", declineReason: null, version: 1 } as const;
  it.each([["Escape", "lost"], ["Close", "fails"]] as const)("lets %s dismiss an uncertain change and retries the same operation inline", async (dismiss, problem) => {
    await show({ ownRsvp: yes }, false, true);
    await tap("Change");
    trouble = [problem];
    await tap("No");
    expect(dialog()?.textContent).toContain(unsure);
    if (dismiss === "Escape") act(() => { dialog()?.dispatchEvent(new Event("cancel", { cancelable: true })); });
    else await tap("Close");
    expect(dialog()).toBeNull();
    expect(text()).toContain(unsure);
    expect(focused()).toBe("Try again");
    await tap("Try again");
    expect(sent).toHaveLength(2);
    expect(sent[0]?.key).toBe(sent[1]?.key);
    expect(stored).toBe(1);
    expect(server.ownRsvp.answer).toBe("no");
  });

  it("can close an uncertain reason sheet and retry the reason without saving it twice", async () => {
    await show({}, false, true);
    await tap("No");
    trouble = ["lost"];
    await tap(labels.time);
    expect(dialog()?.textContent).toContain(unsure);
    await tap("Close");
    expect(dialog()).toBeNull();
    await tap("Try again");
    expect(sent[1]?.key).toBe(sent[2]?.key);
    expect(stored).toBe(2);
    expect(server.ownRsvp.declineReason).toBe("time");
  });

  it.each(["cleared", "rescheduled"])("shows the new choices and focuses the notice when a reply was %s before Change", async (event) => {
    await show({ ownRsvp: yes }, false, true);
    server = { ...server, proposalRevision: event === "rescheduled" ? 2 : 1, ownRsvp: { ...meetup.ownRsvp, version: 2 } };
    await tap("Change");
    expect(dialog()).toBeNull();
    expect(button("Remove my reply")).toBeUndefined();
    expect(button("Yes")).toBeDefined();
    expect(focused()).toBe(event === "rescheduled" ? changed : "Your reply changed somewhere else.");
  });

  it("focuses the reply question after Clear even when the page title can take focus", async () => {
    await show({ ownRsvp: yes }, false, true);
    await tap("Change");
    await tap("Remove my reply");
    expect(dialog()).toBeNull();
    expect(focused()).toBe("Can you make it?");
  });

  it("does not announce a conflict when Chat reads the cleared reply before its write returns", async () => {
    const release = Promise.withResolvers<void>();
    hold = release.promise;
    await show({ ownRsvp: yes }, false, true);
    await tap("Change");
    await tap("Remove my reply");
    act(() => refresh({ ...server, ownRsvp: { ...meetup.ownRsvp, version: 2 } }));
    expect(dialog()?.textContent).not.toContain("Your reply changed somewhere else.");
    await act(async () => { release.resolve(); await settled(); });
    expect(focused()).toBe("Can you make it?");
  });

  it("focuses a reschedule conflict in the card when the Change sheet closes", async () => {
    await show({ ownRsvp: yes }, false, true);
    await tap("Change");
    server = { ...server, proposalRevision: 2, ownRsvp: meetup.ownRsvp };
    await tap("No");
    expect(dialog()).toBeNull();
    expect(focused()).toBe(changed);
    expect(stored).toBe(0);
  });

  it("does not reopen an old reason offer after the answer changes elsewhere and back", async () => {
    await show({}, false, true);
    await tap("No");
    expect(dialog()).not.toBeNull();
    const no = server;
    act(() => refresh({ ...no, ownRsvp: { ...yes, version: 2 } }));
    expect(dialog()).toBeNull();
    act(() => refresh({ ...no, ownRsvp: { ...no.ownRsvp, version: 3 } }));
    expect(dialog()).toBeNull();
    expect(text()).toContain("You can’t go");
  });
});

describe("answering", () => {
  it("asks with three buttons and no draft to save", async () => {
    await show();
    expect(text()).toContain("Can you make it?");
    expect(controls().map((item) => item.textContent)).toEqual(["Yes", "Maybe", "No"]);
    expect(button("Yes")?.closest('[role="group"]')?.getAttribute("aria-labelledby")).toBeTruthy();
  });

  it.each([["Yes", "yes", "You’re going"], ["Maybe", "maybe", "You said maybe"]])("saves %s in one tap, shows the saved reply, and moves focus to it", async (label, answer, line) => {
    await show();
    await tap(label);
    expect(sent.map(({ body }) => body)).toEqual([{ answer, participationMode: "in-person", declineReason: null, proposalRevision: 1, expectedRsvpVersion: 0 }]);
    expect(text()).toContain(line);
    expect(text()).not.toContain("Can you make it?");
    expect(notice.mock.calls).toEqual([["Reply saved."]]);
    expect(focused()).toBe(line);
    expect(onAnswered).toHaveBeenCalledOnce();
  });

  it("sends one reply for a double tap, with every answer held and only the tapped one busy", async () => {
    let release = () => undefined as void;
    hold = new Promise((resolve) => { release = resolve; });
    await show();
    await act(async () => {
      button("Yes")?.click();
      button("Yes")?.click();
      button("No")?.click();
      await settled();
    });
    await tap("Maybe");
    expect(sent).toHaveLength(1);
    expect(["Yes", "Maybe", "No"].map(blocked)).toEqual([true, true, true]);
    expect(["Yes", "Maybe", "No"].map((label) => button(label)?.getAttribute("aria-busy"))).toEqual(["true", null, null]);
    // Nothing says the reply is saved while it is not.
    expect(text()).not.toContain("You’re going");
    await act(async () => { release(); await settled(); await settled(); });
    expect(stored).toBe(1);
    expect(text()).toContain("You’re going");
  });

  it("ignores taps for half a second after it swaps, so a double tap cannot reach Change", async () => {
    await show();
    const control = () => container.querySelector(".reply");
    expect(control()?.hasAttribute("data-settling")).toBe(false);
    await tap("Yes");
    expect(control()?.hasAttribute("data-settling")).toBe(true);
    await vi.waitFor(() => expect(control()?.hasAttribute("data-settling")).toBe(false), { timeout: 2_000 });
  });

  it("leaves focus alone when the member has moved on", async () => {
    let release = () => undefined as void;
    hold = new Promise((resolve) => { release = resolve; });
    await show();
    await tap("Yes");
    const elsewhere = container.querySelector<HTMLElement>('a[href="#elsewhere"]');
    act(() => elsewhere?.focus());
    await act(async () => { release(); await settled(); await settled(); });
    expect(text()).toContain("You’re going");
    expect(document.activeElement).toBe(elsewhere);
  });

  it("shows why the server turned a reply down, and keeps asking", async () => {
    await show();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(() => Promise.resolve(Response.json({ code: "INVALID_INPUT", fieldErrors: { answer: ["Choose another answer."] } }, { status: 400 }))));
    await tap("Yes");
    expect(container.querySelector("[role=alert]")?.textContent).toBe("Choose another answer.");
    expect(blocked("Yes")).toBe(false);
    expect(notice).not.toHaveBeenCalled();
  });

  it("hands over when access is lost", async () => {
    await show();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(() => Promise.resolve(Response.json({ code: "MEETUP_NOT_FOUND" }, { status: 404 }))));
    await tap("Yes");
    expect(onDenied).toHaveBeenCalledOnce();
  });
});

describe("Change", () => {
  const yes: Partial<MeetupDetail> = { ownRsvp: { answer: "yes", participationMode: "in-person", declineReason: null, version: 1 } };

  it("marks the saved answer and sends the version it was read with", async () => {
    await show(yes);
    await tap("Change");
    expect(["Yes", "Maybe", "No"].map((label) => button(label)?.getAttribute("aria-pressed"))).toEqual(["true", "false", "false"]);
    expect(document.activeElement).toBe(button("Yes"));
    await tap("Maybe");
    expect(sent[0]?.body).toMatchObject({ answer: "maybe", expectedRsvpVersion: 1 });
    expect(text()).toContain("You said maybe");
    await tap("Change");
    await tap("Yes");
    expect(sent[1]?.body).toMatchObject({ answer: "yes", expectedRsvpVersion: 2 });
    expect(sent[1]?.key).not.toBe(sent[0]?.key);
  });

  it.each(["Yes", "Close"])("writes nothing for %s", async (label) => {
    await show(yes);
    await tap("Change");
    await tap(label);
    expect(sent).toEqual([]);
    expect(text()).toContain("You’re going");
    expect(document.activeElement).toBe(button("Change"));
  });

  it("clears the reply and asks again", async () => {
    await show(yes);
    await tap("Change");
    const sheet = container.querySelector("dialog[open]");
    expect(sheet).not.toBeNull();
    expect([...sheet?.querySelectorAll(".sheet-rows button") ?? []].map((choice) => choice.textContent))
      .toEqual(["Yes", "Maybe", "No", "Remove my reply"]);
    await tap("Remove my reply");
    expect(sent[0]?.body).toEqual({ answer: null, participationMode: null, declineReason: null, proposalRevision: 1, expectedRsvpVersion: 1 });
    expect(notice.mock.calls).toEqual([["Reply cleared."]]);
    expect(text()).toContain("Can you make it?");
    expect(onAnswered).not.toHaveBeenCalled();
  });
});

describe("No", () => {
  it("saves at once, then offers reasons that each save in one tap", async () => {
    await show();
    await tap("No");
    expect(sent[0]?.body).toMatchObject({ answer: "no", participationMode: null, declineReason: null });
    expect(text()).toContain("You can’t go");
    expect(offered()).toEqual(Object.values(labels));
    expect(text()).toContain("The organizer sees how many chose each reason, never who.");
    await tap(labels.time);
    expect(sent[1]?.body).toMatchObject({ answer: "no", declineReason: "time", expectedRsvpVersion: 1 });
    expect(offered()).toEqual([]);
    expect(text()).toContain(labels.time);
    expect(focused()).toBe("You can’t go");
  });

  it("lets the member skip the reasons without sending anything", async () => {
    await show();
    await tap("No");
    await tap("Skip");
    expect(sent).toHaveLength(1);
    expect(offered()).toEqual([]);
  });

  it("shows a saved reason alone, and Change replaces or clears it", async () => {
    await show({ ownRsvp: { answer: "no", participationMode: null, declineReason: "time", version: 1 } });
    expect(offered()).toEqual([]);
    expect(text()).toContain(labels.time);
    await tap("Change");
    expect(button(labels.time)?.getAttribute("aria-pressed")).toBe("true");
    await tap(labels.place);
    expect(sent[0]?.body).toMatchObject({ answer: "no", declineReason: "place", expectedRsvpVersion: 1 });
    await tap("Change");
    await tap(labels.place);
    expect(sent[1]?.body).toMatchObject({ answer: "no", declineReason: null, expectedRsvpVersion: 2 });
    expect(offered()).toEqual([]);
  });

  it("drops the reason with the answer, and hides the place for an online Meetup", async () => {
    await show({ mode: "online", location: "", meetingUrl: "https://meet.example.test/room", ownRsvp: { answer: "no", participationMode: null, declineReason: "time", version: 1 } });
    await tap("Change");
    expect(offered()).toEqual([labels.time, labels["not-this-time"]]);
    await tap("Yes");
    expect(sent[0]?.body).toMatchObject({ answer: "yes", participationMode: "online", declineReason: null });
  });
});

describe("a hybrid Meetup", () => {
  it("asks how the member will join before it saves", async () => {
    await show(hybrid);
    await tap("Yes");
    expect(sent).toEqual([]);
    expect(dialog()?.querySelector("h2")?.textContent).toBe("How will you join?");
    expect(dialog()?.textContent).toContain("Your reply: Yes");
    await tap("Save");
    expect(dialog()?.textContent).toContain("Choose how you’ll join.");
    expect(sent).toEqual([]);
    choose("online");
    await tap("Save");
    expect(dialog()).toBeNull();
    expect(sent[0]?.body).toMatchObject({ answer: "yes", participationMode: "online" });
    expect(text()).toContain("You’re going");
    expect(text()).toContain("Online");
    expect(focused()).toBe("You’re going");
  });

  it("saves nothing when the sheet is closed", async () => {
    await show(hybrid);
    await tap("Maybe");
    // The second tap of a double tap can land on the dimmed page, which must not close the sheet it just opened.
    await tap("Close");
    expect(dialog()).not.toBeNull();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 520)); });
    choose("online");
    await tap("Close");
    expect(dialog()).toBeNull();
    expect(sent).toEqual([]);
    expect(text()).toContain("Can you make it?");
  });

  it("says No without asking", async () => {
    await show(hybrid);
    await tap("No");
    expect(dialog()).toBeNull();
    expect(sent[0]?.body).toMatchObject({ answer: "no", participationMode: null });
  });

  it("reopens on the saved choice, so it can be changed", async () => {
    await show({ ...hybrid, ownRsvp: { answer: "yes", participationMode: "online", declineReason: null, version: 1 } });
    await tap("Change");
    await tap("Yes");
    expect(dialog()?.querySelector<HTMLInputElement>('input[value="online"]')?.checked).toBe(true);
    choose("in-person");
    await tap("Save");
    expect(sent[0]?.body).toMatchObject({ answer: "yes", participationMode: "in-person", expectedRsvpVersion: 1 });
  });

  it("stops accepting Save when the proposal changes under the open sheet", async () => {
    await show(hybrid);
    await tap("Yes");
    choose("online");
    server = { ...server, proposalRevision: 2, version: 2 };
    act(() => refresh(server));
    expect(dialog()?.textContent).toContain(changed);
    expect(blocked("Save")).toBe(true);
    await tap("Save");
    expect(sent).toEqual([]);
  });
});

describe("an uncertain save", () => {
  it.each(["unsent", "lost", "fails"] as const)("never shows the answer as saved, and Try again sends the same key (%s)", async (problem) => {
    trouble = [problem, "unsent"];
    await show();
    await tap("Yes");
    expect(text()).toContain(unsure);
    expect(text()).not.toContain("You’re going");
    expect(notice).not.toHaveBeenCalled();
    expect(button("Yes")).toBeUndefined();
    expect(document.activeElement).toBe(button("Try again"));
    expect(container.querySelector("[data-release-editing]")).not.toBeNull();
    await tap("Try again");
    expect(text()).toContain(unsure);
    await tap("Try again");
    expect(new Set(sent.map(({ key }) => key)).size).toBe(1);
    expect(new Set(sent.map(({ body }) => JSON.stringify(body))).size).toBe(1);
    expect(sent).toHaveLength(3);
    expect(stored).toBe(1);
    expect(text()).toContain("You’re going");
    expect(notice.mock.calls).toEqual([["Reply saved."]]);
    expect(container.querySelector("[data-release-editing]")).toBeNull();
  });

  it("takes away the toast of an earlier reply, which would read as if this one was saved", async () => {
    await show();
    await tap("Yes");
    expect(toast).toBe("Reply saved.");
    await tap("Change");
    trouble = ["lost"];
    await tap("Maybe");
    expect(text()).toContain(unsure);
    expect(dialog()).toBeNull();
    expect(focused()).toBe("Try again");
    expect(toast).toBe("");
  });

  it("does not claim an answer that was changed elsewhere before Try again", async () => {
    trouble = ["lost"];
    await show();
    await tap("Yes");
    server = { ...server, ownRsvp: { answer: "maybe", participationMode: "in-person", declineReason: null, version: 2 } };
    await tap("Try again");
    expect(stored).toBe(1);
    expect(text()).toContain("You said maybe");
    expect(text()).toContain("Your reply changed somewhere else.");
    expect(notice).not.toHaveBeenCalled();
  });

  it("shows a saved reply as saved when only reading it back fails, and holds Change until that works", async () => {
    readTrouble = [503, 503];
    await show();
    await tap("Yes");
    expect(text()).toContain("You’re going");
    expect(notice.mock.calls).toEqual([["Reply saved."]]);
    expect(button("Change")).toBeUndefined();
    await tap("Try again");
    expect(button("Change")).toBeUndefined();
    await tap("Try again");
    expect(sent).toHaveLength(1);
    expect(button("Change")).toBeDefined();
    expect(notice).toHaveBeenCalledOnce();
    await tap("Change");
    await tap("Maybe");
    expect(sent[1]?.body).toMatchObject({ answer: "maybe", expectedRsvpVersion: 1 });
  });
});

describe("another failure", () => {
  it("confirms the next reply after one that was never read back here", async () => {
    readTrouble = [503];
    await show();
    await tap("Yes");
    expect(button("Change")).toBeUndefined();
    // The page reads the Meetup itself, such as after a live update.
    act(() => refresh(server));
    notice.mockClear();
    onAnswered.mockClear();
    await tap("Change");
    await tap("Maybe");
    expect(notice.mock.calls).toEqual([["Reply saved."]]);
    expect(onAnswered).toHaveBeenCalledOnce();
  });

  it("is announced each time Try again fails, with focus kept there", async () => {
    trouble = ["lost", "lost"];
    await show();
    await tap("Yes");
    const first = container.querySelector("[role=alert]");
    await tap("Try again");
    expect(container.querySelector("[role=alert]")?.textContent).toBe(unsure);
    expect(container.querySelector("[role=alert]")).not.toBe(first);
    expect(document.activeElement).toBe(button("Try again"));
  });

  it("is announced each time reading the Meetup back fails, with focus kept on Try again", async () => {
    readTrouble = [503, 503];
    await show();
    await tap("Yes");
    const first = container.querySelector("[role=alert]");
    expect(first?.textContent).toBe("We couldn’t load the latest details.");
    await tap("Try again");
    expect(container.querySelector("[role=alert]")?.textContent).toBe("We couldn’t load the latest details.");
    expect(container.querySelector("[role=alert]")).not.toBe(first);
    expect(document.activeElement).toBe(button("Try again"));
  });
});

describe("a stale reply", () => {
  it("asks again about a changed proposal and never resends", async () => {
    await show();
    server = { ...server, proposalRevision: 2, version: 2 };
    await tap("Yes");
    expect(sent).toHaveLength(1);
    expect(stored).toBe(0);
    expect(text()).toContain("Can you make it?");
    expect(focused()).toBe(changed);
    expect(notice).not.toHaveBeenCalled();
    await tap("Yes");
    expect(sent[1]?.body).toMatchObject({ proposalRevision: 2, expectedRsvpVersion: 0 });
    expect(sent[1]?.key).not.toBe(sent[0]?.key);
    expect(text()).not.toContain(changed);
    expect(text()).toContain("You’re going");
  });

  it("shows a reply changed in another tab", async () => {
    await show();
    server = { ...server, ownRsvp: { answer: "no", participationMode: null, declineReason: null, version: 1 } };
    await tap("Yes");
    expect(sent).toHaveLength(1);
    expect(text()).toContain("You can’t go");
    expect(text()).toContain("Your reply changed somewhere else.");
    expect(text()).not.toContain(changed);
  });

  it("does not claim a save for a proposal that has moved on since", async () => {
    await show();
    let release = () => undefined as void;
    hold = new Promise((resolve) => { release = resolve; });
    await tap("Yes");
    const read = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation((input, init) => {
      if (init?.method !== "PUT") server = { ...server, proposalRevision: 2, ownRsvp: meetup.ownRsvp };
      if (!read) throw new Error("No server");
      return read(input, init);
    });
    await act(async () => { release(); await settled(); await settled(); });
    expect(text()).toContain(changed);
    expect(text()).toContain("Can you make it?");
    expect(notice).not.toHaveBeenCalled();
  });

  it("says nothing was saved when the latest details cannot be read either", async () => {
    await show();
    server = { ...server, proposalRevision: 2 };
    readTrouble = [503];
    await tap("Yes");
    expect(container.querySelector("[role=alert]")?.textContent).toBe("Your reply wasn’t saved. Try again.");
    expect(blocked("Yes")).toBe(false);
  });

  it("tells the page when replies have closed", async () => {
    await show();
    server = { ...server, status: "cancelled", canRsvp: false };
    await tap("Yes");
    expect(onClosed).toHaveBeenCalledOnce();
    expect(text()).not.toContain("Can you make it?");
    expect(notice).not.toHaveBeenCalled();
  });
});

describe("how the member's name appears", () => {
  const visible = "Your name is on the attendee list";
  const hidden = "Your name is hidden from the attendee list";
  const privacy = () => container.querySelector("a[href='/c/sunday-table/profile#privacy']");
  const reply = (answer: "yes" | "maybe" | "no") => ({ ownRsvp: { answer, participationMode: answer === "no" ? null : "in-person" as const, declineReason: null, version: 1 } });

  it.each(["yes", "maybe"] as const)("says whether it is listed after %s, with the Privacy link", async (answer) => {
    await show(reply(answer));
    expect(text()).toContain(visible);
    expect(privacy()?.textContent).toBe("Privacy settings");
    act(() => refresh({ ...server, ownAttendanceShown: false }));
    expect(text()).toContain(hidden);
    expect(text()).not.toContain(visible);
  });

  it("says nothing before a reply, after No, or while Attendee Names is off", async () => {
    await show();
    expect(privacy()).toBeNull();
    act(() => refresh({ ...server, ...reply("no") }));
    expect(privacy()).toBeNull();
    act(() => root.unmount());
    root = createRoot(container);
    await show(reply("yes"), false);
    expect(text()).toContain("You’re going");
    expect(text()).not.toContain("attendee list");
    expect(privacy()).toBeNull();
  });
});

describe("sharing a name on a No", () => {
  const organizerId = "2c9d2a6e-7f57-4d0e-9a53-4f9b6c1f2a11";
  const naming = { organizerId, organizerName: "Olive", available: true, shared: false, needsNewReply: false };
  const unanswered = { ownRsvp: { ...meetup.ownRsvp, nameSharing: naming } };
  const declined = (nameSharing: Partial<typeof naming> = {}) =>
    ({ ownRsvp: { answer: "no" as const, participationMode: null, declineReason: null, version: 1, nameSharing: { ...naming, ...nameSharing } } });
  const warning = "Only Olive will see your name on this reply. In a small group, reason totals can let someone guess your reason.";

  it("explains before answering, saves No unnamed, and shares only on the separate button", async () => {
    await show(unanswered);
    expect(text()).toContain("No saves without your name. Sharing it is optional.");
    await tap("No");
    expect(sent[0]?.body.shareNameWith).toBeNull();
    expect(text()).toContain(warning);
    await tap(labels.time);
    expect(sent[1]?.body.shareNameWith).toBeNull();
    expect(text()).not.toContain("Name shared with Olive.");

    await tap("Change");
    await tap("Show my name to the organizer");
    expect(sent[2]?.body).toMatchObject({ answer: "no", declineReason: "time", shareNameWith: organizerId });
    expect(button("Hide my name")).toBeDefined();
    expect(text()).toContain("Your name is shared with Olive.");
    expect(text()).toContain("In a small group, reason totals can let someone guess your reason.");
    expect(onAnswered).toHaveBeenCalledTimes(1);

    // A reason edit keeps the saved choice, and Hide keeps the answer and reason.
    await tap(labels["not-this-time"]);
    expect(sent[3]?.body.shareNameWith).toBe(organizerId);
    await tap("Change");
    await tap("Hide my name");
    expect(sent[4]?.body).toMatchObject({ answer: "no", declineReason: "not-this-time", shareNameWith: null });
    expect(button("Show my name to the organizer")).toBeDefined();
    expect(server.ownRsvp.nameSharing?.shared).toBe(false);
  });

  it.each([false, true])("offers the choice in Change and never grants it by closing or skipping (compact: %s)", async (compact) => {
    await show(declined(), true, compact);
    await tap("Change");
    expect(button("Show my name to the organizer")).toBeDefined();
    await tap("Close");
    expect(sent).toHaveLength(0);
    await tap("Change");
    await tap("Show my name to the organizer");
    expect(sent).toHaveLength(1);
    expect(button("Hide my name")).toBeDefined();
  });

  it("asks for a fresh No before an older reply can share", async () => {
    await show(declined({ needsNewReply: true }));
    await tap("Change");
    expect(text()).toContain("To share your name with Olive, remove this reply and answer No again.");
    expect(button("Show my name to the organizer")).toBeUndefined();
  });

  it("keeps Hide, and offers no new sharing, while names are unavailable", async () => {
    await show(declined({ available: false, shared: true }), false);
    await tap("Change");
    expect(text()).toContain("You chose to show Olive your name. It isn’t shown right now.");
    await tap("Hide my name");
    expect(sent[0]?.body.shareNameWith).toBeNull();
    await tap("Change");
    expect(button("Show my name to the organizer")).toBeUndefined();
  });

  it("says nothing about the name to the organizer, or when sharing is not on offer", async () => {
    await show({ viewerIsOrganizer: true }, true);
    expect(text()).not.toContain("No saves without your name");
    act(() => refresh({ ...server, ...{ ownRsvp: { ...meetup.ownRsvp, nameSharing: { ...naming, available: false } } } }));
    expect(text()).not.toContain("No saves without your name");
  });
});
