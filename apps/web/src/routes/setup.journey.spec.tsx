import { act } from "react";
import { expect, it } from "vitest";
import type { AccountSetup, CommunitySetup } from "@folkstead/contracts/setup";
import { button, container, element, first, home, homePath, interact, mockApi, priorities, rescheduled, updatesSection, visit } from "../journey-harness";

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

const titles = () => Array.from(container.querySelectorAll(".setup-steps h2"), (heading) => heading.textContent);
const row = (title: string) => {
  const found = Array.from(container.querySelectorAll(".setup-steps > li")).find((item) => item.querySelector("h2")?.textContent === title);
  if (!found) throw new Error("Missing step " + title);
  return found;
};
const skipButton = (title: string) => row(title).querySelector("button");

it("lists a new member's account steps once beside the community's and skips a shared step in both", async () => {
  const account = accountSetup();
  const community = communitySetup();
  const { posts } = mockSetup(account, community, (path) => {
    if (path === accountPath + "/skip") return Response.json(accountSetup({ steps: [{ id: "usual-times", status: "skipped" }, ...account.steps.slice(1)] }));
    if (path === communityPath + "/skip") return Response.json(communitySetup({ steps: [{ id: "profile-basics", status: "open" }, { id: "usual-times", status: "skipped" }, { id: "notifications", status: "done" }] }));
    return undefined;
  });
  await visit("/c/sunday-table/setup");
  expect(container.querySelector("h1")?.textContent).toBe("Community Setup");
  expect(container.querySelector(".intro .eyebrow")?.textContent).toBe(first.name);
  expect(titles()).toEqual(["Profile Photo", "Usual Times", "Notifications", "Account Recovery"]);
  expect(row("Notifications").textContent).toContain("Done");
  expect(skipButton("Notifications")).toBeNull();
  // One filled action: the next open step.
  expect(Array.from(container.querySelectorAll("main .button--primary"), (item) => item.textContent)).toEqual(["Add a photo"]);

  const skip = skipButton("Usual Times");
  expect(skip?.getAttribute("aria-label")).toBe("Skip Usual Times");
  act(() => skip?.focus());
  await interact(() => skip?.click());
  expect(posts()).toEqual([[accountPath + "/skip", JSON.stringify({ step: "usual-times" })], [communityPath + "/skip", JSON.stringify({ step: "usual-times" })]]);
  expect(row("Usual Times").textContent).toContain("Skipped");
  expect(document.activeElement?.textContent).toBe("Set usual times");
});

it("shows only the community's steps once account setup is finished, and finishes into Home", async () => {
  const { posts } = mockSetup(accountSetup({ complete: true }), communitySetup(), (path) =>
    path === communityPath + "/complete" ? Response.json(communitySetup({ complete: true })) : undefined);
  const app = await visit("/c/sunday-table/setup");
  expect(titles()).toEqual(["Profile Photo", "Usual Times", "Notifications"]);
  await interact(() => button("Skip remaining steps")?.click());
  expect(posts()).toEqual([[communityPath + "/complete", undefined]]);
  expect(app.state.location.pathname).toBe("/c/sunday-table/home");
});

it("keeps the steps and offers a retry when a skip cannot be saved", async () => {
  mockSetup(accountSetup(), communitySetup(), (path) => path === accountPath + "/skip" ? new Response(null, { status: 503 }) : undefined);
  await visit("/account/setup");
  expect(container.querySelector("h1")?.textContent).toBe("Account Setup");
  expect(titles()).toEqual(["Usual Times", "Notifications", "Account Recovery"]);
  await interact(() => skipButton("Account Recovery")?.click());
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("We couldn’t save that. Try again.");
  expect(skipButton("Account Recovery")?.disabled).toBe(false);
});

it("opens a step with a way back to the checklist, and to the page’s own parent when it is opened directly", async () => {
  mockSetup(accountSetup(), communitySetup());
  const usualTimes = Promise.withResolvers<Response>();
  mockSetup(accountSetup(), communitySetup(), (path) => path === "/api/account/usual-times" ? usualTimes.promise : undefined);
  const app = await visit("/c/sunday-table/setup");
  await interact(() => { void app.navigate({ to: "/account/usual-times", state: { setupReturn: { slug: first.slug } } }); });
  // The checklist stays on screen while the next page loads, and must not link back to itself.
  expect(container.querySelector("h1")?.textContent).toBe("Community Setup");
  expect(container.querySelector(".back-link")?.textContent).toBe("Back to Home");
  await interact(() => usualTimes.resolve(Response.json({ slots: [], reminder: null })));
  expect(container.querySelector("h1")?.textContent).toBe("When Are You Usually Free?");
  expect(container.querySelector(".back-link")?.textContent).toBe("Back to Community Setup");
  expect(element(".back-link", HTMLAnchorElement).getAttribute("href")).toBe("/c/sunday-table/setup");
  await interact(() => { void app.navigate({ to: "/account/sign-in" }); });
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
