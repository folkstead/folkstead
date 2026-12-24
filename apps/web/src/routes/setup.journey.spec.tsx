import { beforeEach, expect, it } from "vitest";
import type { AccountSetup, CommunitySetup } from "@folkstead/contracts/setup";
import { button, container, element, first, home, homePath, interact, mockApi, priorities, rescheduled, updatesSection, visit } from "../journey-harness";
import { stepStatus } from "../setup/setup-progress";

const accountPath = "/api/account/setup";
const communityPath = "/api/communities/" + first.id + "/setup";
const requiredPath = "/api/communities/" + first.id + "/profile-dates/me/required";
const promptPath = "/api/communities/" + first.id + "/notifications/prompt";

const accountSetup = (over: Partial<AccountSetup> = {}): AccountSetup => ({
  complete: false, steps: [{ id: "usual-times", status: "open" }, { id: "notifications", status: "open" }, { id: "recovery", status: "open" }], ...over,
});
const communitySetup = (over: Partial<CommunitySetup> = {}): CommunitySetup => ({
  complete: false, repeat: false,
  steps: [{ id: "profile-basics", status: "open" }, { id: "usual-times", status: "open" }, { id: "notifications", status: "done" }], ...over,
});

/** Answers both checklists, so a spec can start with unfinished setup. `reply` answers a POST, and everything else under the community. */
function mockSetup(account: AccountSetup, community: CommunitySetup, reply: (path: string, options?: RequestInit) => Response | Promise<Response> | undefined = () => undefined) {
  const fetcher = mockApi((path, options) => reply(path, options) ?? (path === "/api/communities/" + first.slug ? Response.json(first) : Response.json(home())));
  const base = fetcher.getMockImplementation();
  fetcher.mockImplementation((path, options) => {
    if (options?.method !== "POST" && path === accountPath) return Promise.resolve(Response.json(account));
    if (options?.method !== "POST" && path === communityPath) return Promise.resolve(reply(path, options) ?? Response.json(community));
    return base ? base(path, options) : Promise.reject(new Error("Expected the harness API"));
  });
  return { fetcher, posts: () => fetcher.mock.calls.filter(([, options]) => options?.method === "POST").map(([path, options]) => [path, options?.body]) };
}

beforeEach(() => sessionStorage.clear());

const heading = () => container.querySelector("h1")?.textContent;
const timesPath = "/api/account/usual-times";
const emptyTimes = { slots: [], reminder: null };

it("keeps setup on Notifications until a second change is confirmed", async () => {
  const account = accountSetup({ complete: true });
  const community = communitySetup({ steps: [{ id: "notifications", status: "open" }] });
  const pending = Promise.withResolvers<Response>();
  const saved = { limit: "full", detail: "names", muted: false, chatMuted: true, announcementsMuted: false };
  let writes = 0;
  mockSetup(account, community, (path, options) => {
    if (path === "/api/notifications") return Response.json({
      communities: [{ ...saved, chatMuted: false, id: first.id, name: first.name, theme: first.theme }],
      deviceAlerts: "unavailable",
    });
    if (path === "/api/communities/" + first.id + "/notifications/preferences" && options?.method === "PUT") {
      writes++;
      if (writes === 2) return pending.promise;
      community.steps = [{ id: "notifications", status: "done" }];
      community.complete = true;
      return Response.json({ ...saved, announcementsMuted: writes === 3 });
    }
    return undefined;
  });

  await visit("/c/sunday-table/setup");
  await interact(() => element(".notification-community button", HTMLButtonElement).click());
  const toggle = (label: string) => Array.from(container.querySelectorAll(".notification-community label"))
    .find((field) => field.textContent === label)?.querySelector("input");
  await interact(() => toggle("Community Chat alerts")?.click());
  expect(toggle("Community Chat alerts")?.checked).toBe(false);
  await interact(() => toggle("Announcement alerts")?.click());
  expect(button("Save and continue")?.disabled).toBe(true);
  expect(button("Skip")?.disabled).toBe(true);
  await interact(() => pending.resolve(new Response(null, { status: 503 })));
  expect(button("Save and continue")?.disabled).toBe(true);
  expect(button("Skip")?.disabled).toBe(false);
  expect(container.textContent).toContain("We couldn’t save your notification settings.");
  await interact(() => button("Save and continue")?.click());
  expect(heading()).toBe("Notifications");
  await interact(() => button("Try again")?.click());
  expect(toggle("Announcement alerts")?.checked).toBe(false);
  expect(button("Save and continue")?.disabled).toBe(false);
  await interact(() => button("Save and continue")?.click());
  expect(heading()).toBe("You’re all set.");
});

it("keeps the saved community Notifications status after account setup skipped its device step", () => {
  const account = accountSetup({ complete: true, steps: [{ id: "notifications", status: "skipped" }] });
  const community = communitySetup({ complete: true, steps: [{ id: "notifications", status: "done" }] });
  expect(stepStatus({ account, community }, "notifications", true)).toBe("done");
  expect(stepStatus({ account, community: null }, "notifications", true)).toBe("skipped");
});

it("opens Usual Times in account setup and advances only after a confirmed save", async () => {
  const account = accountSetup({ steps: [{ id: "usual-times", status: "open" }, { id: "recovery", status: "open" }] });
  let reject = true;
  mockSetup(account, communitySetup(), (path, options) => {
    if (path !== timesPath) return undefined;
    if (options?.method !== "PUT") return Response.json(emptyTimes);
    if (reject) return new Response(null, { status: 503 });
    account.steps = [{ id: "usual-times", status: "done" }, { id: "recovery", status: "open" }];
    return Response.json({ slots: [{ day: "mon", part: "evening" }], reminder: null });
  });
  await visit("/account/setup");
  expect(heading()).toBe("Usual Times");
  expect(container.textContent).toContain("Step 1 of 2");
  await interact(() => button("Save and continue")?.click());
  expect(container.textContent).toContain("Choose at least one time");
  await interact(() => element('button[aria-label="Monday evening"]', HTMLButtonElement).click());
  await interact(() => button("Save and continue")?.click());
  expect(heading()).toBe("Usual Times");
  expect(container.textContent).toContain("We couldn’t save your usual times");
  reject = false;
  await interact(() => button("Save and continue")?.click());
  expect(heading()).toBe("Account Recovery");
  expect(container.textContent).toContain("Step 2 of 2");
});

it("retries only the unfinished half of a shared skip and keeps its place when setup resumes", async () => {
  const account = accountSetup({ steps: [{ id: "usual-times", status: "open" }, { id: "recovery", status: "open" }] });
  const community = communitySetup({ steps: [{ id: "profile-basics", status: "done" }, { id: "usual-times", status: "open" }] });
  let reject = true;
  const { posts } = mockSetup(account, community, (path) => {
    if (path === timesPath) return Response.json(emptyTimes);
    if (path === communityPath + "/skip") {
      community.steps = [{ id: "profile-basics", status: "done" }, { id: "usual-times", status: "skipped" }];
      community.complete = true;
      return Response.json(community);
    }
    if (path === accountPath + "/skip") {
      if (reject) return new Response(null, { status: 503 });
      account.steps = [{ id: "usual-times", status: "skipped" }, { id: "recovery", status: "open" }];
      return Response.json(account);
    }
    return undefined;
  });
  const app = await visit("/c/sunday-table/setup");
  expect(container.textContent).toContain("Step 2 of 3");
  await interact(() => button("Skip")?.click());
  expect(container.textContent).toContain("We couldn’t confirm your progress");
  expect(heading()).toBe("Usual Times");
  reject = false;
  await interact(() => button("Skip")?.click());
  expect(posts().map(([path]) => path)).toEqual([communityPath + "/skip", accountPath + "/skip", accountPath + "/skip"]);
  expect(heading()).toBe("Account Recovery");
  await interact(() => element('.setup-actions a[href="/c/sunday-table/home"]', HTMLAnchorElement).click());
  expect(app.state.location.pathname).toBe("/c/sunday-table/home");
  expect(container.querySelector("#community-home-setup")?.textContent).toBe("Finish Setup");
  await interact(() => element('section[aria-labelledby="community-home-setup"] a', HTMLAnchorElement).click());
  expect(heading()).toBe("Account Recovery");
  expect(container.textContent).toContain("Step 3 of 3");
});

it("keeps completed account steps in the count after the community's Usual Times step disappears", async () => {
  const account = accountSetup({ steps: [{ id: "usual-times", status: "open" }, { id: "recovery", status: "done" }] });
  const community = communitySetup({ steps: [{ id: "profile-basics", status: "done" }, { id: "usual-times", status: "open" }, { id: "notifications", status: "open" }] });
  mockSetup(account, community, (path, options) => {
    if (path !== timesPath) return undefined;
    if (options?.method !== "PUT") return Response.json(emptyTimes);
    account.steps = [{ id: "usual-times", status: "done" }, { id: "recovery", status: "done" }];
    account.complete = true;
    community.steps = [{ id: "profile-basics", status: "done" }, { id: "notifications", status: "open" }];
    return Response.json({ slots: [{ day: "mon", part: "evening" }], reminder: null });
  });
  await visit("/c/sunday-table/setup");
  expect(container.textContent).toContain("Step 2 of 4");
  await interact(() => element('button[aria-label="Monday evening"]', HTMLButtonElement).click());
  await interact(() => button("Save and continue")?.click());
  expect(heading()).toBe("Notifications");
  expect(container.textContent).toContain("Step 3 of 4");
});

it("keeps a standalone editor’s normal return even with an unrelated setup state", async () => {
  mockSetup(accountSetup(), communitySetup(), (path) =>
    path === timesPath ? Response.json(emptyTimes) : undefined);
  const app = await visit("/account/usual-times");
  expect(container.querySelector(".back-link")?.textContent).toBe("Back to Your Communities");
  await interact(() => { void app.navigate({ to: "/account/usual-times", state: { setupReturn: { slug: first.slug } } }); });
  expect(container.querySelector(".back-link")?.textContent).toBe("Back to Your Communities");
});

it("replaces Home's other prompts with one setup card until setup is finished", async () => {
  const reminders = [{ id: "5a3c7f0e-45a7-4b0b-9d0e-1f1f6c1d7a10", kind: "usual-times" }, { id: "0f1d8f52-0f3f-4f43-8a3d-0c5f9f9f2b11", kind: "profile-photo" }];
  const { fetcher, posts } = mockSetup(accountSetup({ complete: true }), communitySetup(), (path) => {
    if (path === homePath) return Response.json({ ...home(), reminders });
    if (path === communityPath + "/complete") return Response.json(communitySetup({ complete: true }));
    return undefined;
  });
  const called = (path: string) => fetcher.mock.calls.some(([url]) => url === path);
  await visit("/c/sunday-table/home");
  const card = element('section[aria-labelledby="community-home-setup"]', HTMLElement);
  expect(card.querySelector("h2")?.textContent).toBe("Finish Setup");
  expect(card.querySelector("a")?.getAttribute("href")).toBe("/c/sunday-table/setup");
  expect(container.textContent).toContain("Add a profile photo");
  expect(container.textContent).not.toContain("Review your usual times");
  expect(called(requiredPath)).toBe(false);
  expect(called(promptPath)).toBe(false);

  await interact(() => button("Dismiss")?.click());
  expect(posts()[0]).toEqual([communityPath + "/complete", undefined]);
  expect(container.querySelector("#community-home-setup")).toBeNull();
  expect(document.activeElement).toBe(container.querySelector(".home-greeting"));
  expect(container.textContent).toContain("Review your usual times");
  expect(called(requiredPath)).toBe(true);
});

it("keeps the Meetup loading placeholder until the initial required profile check completes", async () => {
  const fields = Promise.withResolvers<Response>();
  const { fetcher } = mockSetup(accountSetup({ complete: true }), communitySetup({ complete: true }));
  const original = fetcher.getMockImplementation();
  fetcher.mockImplementation((path, options) => path === requiredPath ? fields.promise :
    original ? original(path, options) : Promise.reject(new Error("Expected the harness API")));
  await visit("/c/sunday-table/home");
  expect(container.textContent).toContain("Loading meetups");
  expect(container.textContent).not.toContain("No upcoming meetups are confirmed.");
  await interact(() => fields.resolve(Response.json({ missing: [], dismissed: false })));
  expect(container.textContent).toContain("No upcoming meetups are confirmed.");
});

it("keeps expanded Meetup changes mounted while setup finishes and the required profile check loads", async () => {
  const notices = ["1", "2", "3", "4"].map((digit) => ({
    ...rescheduled, meetupId: "00000000-0000-4000-8000-00000000000" + digit, title: "Meetup " + digit,
  }));
  const fields = Promise.withResolvers<Response>();
  const { fetcher } = mockSetup(accountSetup({ complete: true }), communitySetup(), (path) => {
    if (path === homePath) return Response.json(home(priorities(notices)));
    if (path === communityPath + "/complete") return Response.json(communitySetup({ complete: true }));
    return undefined;
  });
  const original = fetcher.getMockImplementation();
  fetcher.mockImplementation((path, options) => path === requiredPath ? fields.promise :
    original ? original(path, options) : Promise.reject(new Error("Expected the harness API")));
  await visit("/c/sunday-table/home");
  const changes = element(updatesSection, HTMLElement);
  await interact(() => button("See all 4 changes")?.click());
  await interact(() => button("Dismiss")?.click());
  expect(element(updatesSection, HTMLElement)).toBe(changes);
  expect(changes.querySelectorAll("article")).toHaveLength(4);
  await interact(() => fields.resolve(Response.json({ missing: [], dismissed: false })));
  expect(element(updatesSection, HTMLElement)).toBe(changes);
  expect(changes.querySelectorAll("article")).toHaveLength(4);
});

it("offers to repeat setup when an admin asked", async () => {
  mockSetup(accountSetup({ complete: true }), communitySetup({ repeat: true }));
  await visit("/c/sunday-table/home");
  expect(container.querySelector("#community-home-setup")?.textContent).toBe("Repeat Setup");
});

it("refreshes a repeat request before another dismissal when the old request is stale", async () => {
  const membershipId = "089d58ee-125e-4b0a-9d7c-d1283919093a";
  const repeatId = "218c2fff-c559-4d4f-a5fc-2c9f397fcbac";
  const nextRepeatId = "bdead478-ce08-495d-a8b9-5072e64220b7";
  const community = communitySetup({ repeat: true, sequence: { membershipId, repeatId } });
  let dismissals = 0;
  const { posts } = mockSetup(accountSetup({ complete: true }), community, (path) => {
    if (path !== communityPath + "/complete") return undefined;
    dismissals++;
    if (dismissals === 1) {
      community.sequence = { membershipId, repeatId: nextRepeatId };
      return new Response(null, { status: 409 });
    }
    return Response.json(communitySetup({ complete: true }));
  });
  await visit("/c/sunday-table/home");
  await interact(() => button("Dismiss")?.click());
  expect(dismissals).toBe(1);
  expect(container.querySelector("#community-home-setup")?.textContent).toBe("Repeat Setup");
  await interact(() => button("Dismiss")?.click());
  expect(posts()).toEqual([
    [communityPath + "/complete", JSON.stringify({ sequence: { membershipId, repeatId } })],
    [communityPath + "/complete", JSON.stringify({ sequence: { membershipId, repeatId: nextRepeatId } })],
  ]);
});

it("shows neither the setup card nor the prompts behind it when setup cannot be read", async () => {
  const { fetcher } = mockSetup(accountSetup({ complete: true }), communitySetup(), (path) => path === communityPath ? new Response(null, { status: 503 }) : undefined);
  await visit("/c/sunday-table/home");
  expect(container.querySelector("#community-home-setup")).toBeNull();
  expect(fetcher.mock.calls.some(([url]) => url === requiredPath || url === promptPath)).toBe(false);
  expect(container.querySelector("#community-home-next")).not.toBeNull();
});

it("offers unfinished account setup in Your Communities and the account menu only", async () => {
  mockSetup(accountSetup(), communitySetup({ complete: true }));
  await visit("/communities");
  expect(container.querySelector('main a[href="/account/setup"]')?.textContent).toContain("Finish Account Setup");
  await interact(() => element(".account-trigger", HTMLButtonElement).click());
  expect(container.querySelector('#account-menu a[href="/account/setup"]')?.textContent).toBe("Account Setup");
});

it("offers no account setup once it is finished", async () => {
  mockSetup(accountSetup({ complete: true }), communitySetup({ complete: true }));
  await visit("/communities");
  await interact(() => element(".account-trigger", HTMLButtonElement).click());
  expect(container.querySelector("h1")?.textContent).toBe("Your Communities");
  expect(container.querySelector('a[href="/account/setup"]')).toBeNull();
});
