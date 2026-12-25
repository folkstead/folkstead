import { beforeEach, expect, it, vi } from "vitest";
import type { CommunitySetup } from "@folkstead/contracts/setup";
import { accountChange, forgetAccount, reloadOnAccountChange } from "#platform/web";
import { button, container, emptyPage, first, home, interact, listItem, meetupId, second, meetupsBase, mockApi, remountRoot, submit, visit, write } from "../journey-harness";

const invitationsPath = "/api/communities/" + first.id + "/invitations";
const setupPath = "/api/communities/" + first.id + "/setup";
const address = "friend@example.test";
const invitation = {
  id: "7a1d0f6e-52b4-4a8a-9d35-21f1c2a7b901", recipientType: "email", email: address, status: "pending",
  deliveryStatus: "not_requested", expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
};
const generated = { invitation, url: "https://folkstead.example/invitations/river-hill" };

const openSetup: CommunitySetup = {
  complete: false, repeat: false, sequence: { membershipId: "c3b0c4a4-2d9e-4f59-8c5e-5c7a3b1b4a10", repeatId: null },
  steps: [{ id: "profile-basics", status: "open" }],
};

function mockOwner(over: Partial<typeof first> = {}, setup: CommunitySetup = openSetup) {
  let community = { ...first, ...over };
  let meetups: unknown[] | undefined = [];
  let current = setup;
  let accountOpen = false;
  let generating: Promise<Response> | undefined;
  const fetcher = mockApi((path, options) => {
    if (path === "/api/communities" && options?.method === "POST") return Response.json(community, { status: 201 });
    if (path === "/api/communities/" + community.slug) return Response.json(community);
    if (path === "/api/communities/" + second.slug) return Response.json(second);
    if (path === invitationsPath + "/generate") return generating ?? Response.json(generated, { status: 201 });
    if (path === invitationsPath) return Response.json([invitation]);
    if (path.startsWith(meetupsBase + "?")) {
      return meetups ? Response.json({ ...emptyPage, items: meetups }) : Response.json({ code: "NOT_FOUND" }, { status: 404 });
    }
    return Response.json(home());
  });
  const base = fetcher.getMockImplementation();
  fetcher.mockImplementation((path, options) => {
    if (path === setupPath && options?.method !== "POST") return Promise.resolve(Response.json(current));
    if (path === "/api/account/setup" && accountOpen) {
      return Promise.resolve(Response.json({ complete: false, steps: [{ id: "recovery", status: "open" }] }));
    }
    if (path === setupPath + "/complete") {
      current = { ...current, complete: true };
      return Promise.resolve(Response.json(current));
    }
    return base ? base(path, options) : Promise.reject(new Error("Expected the harness API"));
  });
  return {
    fetcher,
    schedule: () => { meetups = [listItem(meetupId, "Weekly walk", { seriesId: meetupId })]; },
    turnMeetupsOff: () => {
      meetups = undefined;
      community = { ...community, features: without(community.features) };
    },
    completeElsewhere: () => { current = { ...current, complete: true }; },
    openAccountSetup: () => { accountOpen = true; },
    hold: () => {
      let release = () => {};
      generating = new Promise((resolve) => { release = () => resolve(Response.json(generated, { status: 201 })); });
      return () => release();
    },
  };
}

const without = (features: typeof first.features) =>
  features.filter((feature) => !["meetups", "find-a-time", "meetup-feedback", "attendee-names"].includes(feature));
const storedInvitations = () => Object.keys(sessionStorage).filter((key) => (sessionStorage.getItem(key) ?? "").includes(generated.url));

beforeEach(() => {
  forgetAccount();
  sessionStorage.clear();
});

const heading = () => container.querySelector("h1")?.textContent;
const link = (name: string) => Array.from(container.querySelectorAll("a")).find((item) => item.textContent === name);
const posts = (fetcher: ReturnType<typeof mockApi>) => fetcher.mock.calls.filter(([, options]) => options?.method === "POST").map(([path]) => path);

async function create() {
  await visit("/communities/new");
  await interact(() => {
    write("[name=name]", first.name);
    write("[name=purpose]", "We take a walk every Tuesday.");
    write("[name=displayName]", first.membership.displayName);
  });
  await interact(submit);
  await interact(submit);
  await interact(() => write("[name=guidelines]", first.guidelines));
  await interact(submit);
}

it("says the community is ready and walks the owner through an invitation and a first meetup", async () => {
  const { fetcher, schedule } = mockOwner();
  await create();

  expect(heading()).toBe("Sunday Table is ready.");
  expect(container.textContent).toContain("Nothing is scheduled yet.");
  await interact(() => button("Get started")?.click());
  expect(heading()).toBe("Invite People");
  await interact(() => write("input[type=email]", address));
  await interact(submit);
  expect(container.textContent).toContain(generated.url);
  expect(posts(fetcher).filter((path) => path === invitationsPath + "/generate")).toHaveLength(1);

  // A reload keeps the link without asking for another.
  remountRoot();
  await visit("/c/sunday-table/setup");
  expect(heading()).toBe("Invite People");
  expect(container.textContent).toContain(generated.url);
  await interact(() => button("Continue")?.click());

  expect(heading()).toBe("Plan your first meetup");
  expect(link("Plan your first meetup")?.getAttribute("href")).toBe("/c/sunday-table/meetups/new");
  schedule();
  remountRoot();
  await visit("/c/sunday-table/setup");
  expect(container.textContent).toContain("Weekly walk");
  await interact(() => button("Continue")?.click());
  expect(heading()).toBe("Profile Photo");
  expect(container.textContent).toContain("Step 3 of");
  expect(posts(fetcher).filter((path) => path === invitationsPath + "/generate")).toHaveLength(1);
  expect(posts(fetcher).filter((path) => path.startsWith(meetupsBase))).toHaveLength(0);
});

it("skips the meetup step when Meetups are off", async () => {
  mockOwner({ features: without(first.features) });
  await create();

  expect(container.textContent).toContain("Meetups are off in this community.");
  await interact(() => button("Get started")?.click());
  await interact(() => button("Skip")?.click());
  expect(heading()).toBe("Profile Photo");
  expect(container.textContent).toContain("Step 2 of");
});

it("leaves setup without owner steps when someone else opens it", async () => {
  mockOwner();
  await visit("/c/sunday-table/setup");
  expect(heading()).toBe("Profile Photo");
});

async function invite() {
  await interact(() => button("Get started")?.click());
  await interact(() => write("input[type=email]", address));
  await interact(submit);
}

it("moves focus to the new invitation message under the page title", async () => {
  mockOwner();
  await create();
  await invite();

  expect(document.activeElement?.tagName).toBe("H2");
  expect(document.activeElement?.textContent).toBe("Invitation Message");
});

it("drops the meetup step when Meetups are turned off meanwhile", async () => {
  const { turnMeetupsOff } = mockOwner();
  await create();
  await interact(() => button("Get started")?.click());
  turnMeetupsOff();
  await interact(() => button("Skip")?.click());

  await vi.waitFor(() => expect(heading()).toBe("Profile Photo"));
  expect(container.textContent).toContain("Step 2 of");
});

it.each([
  ["this tab forgets its account", () => { forgetAccount(); }],
  ["the session now belongs to someone else", () => {
    vi.spyOn(accountChange, "reload").mockImplementation(() => {});
    reloadOnAccountChange(409, "ACCOUNT_CHANGED");
  }],
])("forgets the invitation link when %s", async (_, change) => {
  mockOwner();
  await create();
  await invite();
  expect(storedInvitations()).toHaveLength(1);

  change();

  expect(storedInvitations()).toEqual([]);
});

it("forgets the invitation link when another community opens", async () => {
  mockOwner();
  await create();
  await invite();
  remountRoot();
  await visit("/c/" + first.slug + "/home");
  expect(storedInvitations(), "its own community keeps it").toHaveLength(1);

  remountRoot();
  await visit("/c/" + second.slug + "/home");

  expect(storedInvitations()).toEqual([]);
});

it("forgets the invitation link when setup is dismissed on Home", async () => {
  mockOwner();
  await create();
  await invite();
  remountRoot();
  await visit("/c/" + first.slug + "/home");
  await interact(() => button("Dismiss")?.click());

  expect(storedInvitations()).toEqual([]);
});

it("forgets the invitation link when Home finds setup finished elsewhere", async () => {
  const { completeElsewhere } = mockOwner();
  await create();
  await invite();
  completeElsewhere();
  remountRoot();
  await visit("/c/" + first.slug + "/home");

  expect(storedInvitations()).toEqual([]);
});

it("forgets the invitation link when community setup finished elsewhere during account setup", async () => {
  const { completeElsewhere, openAccountSetup } = mockOwner();
  await create();
  await invite();
  openAccountSetup();
  completeElsewhere();
  remountRoot();
  await visit("/c/" + first.slug + "/home");

  expect(container.textContent).toContain("Finish Setup");
  expect(storedInvitations()).toEqual([]);
});

const quietPages = ["/invitations/not.a.token", "/privacy", "/terms"];
const session = (id: string) => (path: string) => path === "/api/session" ? Response.json({ id, email: id + "@example.test" }) : undefined;

/** Opens a page that reads nothing of its own, in a tab that reloaded and still holds the owner's link. */
async function reopenOn(page: string, answer: (path: string) => Response | undefined) {
  mockOwner();
  await create();
  await invite();
  remountRoot();
  const fetcher = mockApi(() => Response.json({}));
  fetcher.mockImplementation((path) => {
    const response = answer(path);
    return response ? Promise.resolve(response) : Promise.reject(new TypeError("Failed to fetch"));
  });
  await visit(page);
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledWith("/api/session", expect.anything()));
  await interact(() => undefined);
}

it.each(quietPages)("forgets the invitation link on %s once another account is signed in", async (page) => {
  await reopenOn(page, session("south"));
  expect(storedInvitations()).toEqual([]);
});

it.each(quietPages)("forgets the invitation link on %s once signed out", async (page) => {
  await reopenOn(page, () => new Response(null, { status: 401 }));
  expect(storedInvitations()).toEqual([]);
});

it.each(quietPages)("keeps the current owner's invitation link on %s", async (page) => {
  await reopenOn(page, session("north"));
  expect(storedInvitations()).toHaveLength(1);
});

it.each([
  ["the server cannot be reached", () => undefined],
  ["the server fails", () => Response.json({ code: "INTERNAL" }, { status: 500 })],
])("keeps the invitation link when %s", async (_, answer) => {
  await reopenOn("/privacy", answer);
  expect(storedInvitations()).toHaveLength(1);
});

it.each([
  ["/c/" + first.slug + "/home", "/sign-in"],
  ["/c/" + first.slug + "/home", "/sign-up"],
  ["/privacy", "/sign-in"],
  ["/privacy", "/sign-up"],
])("forgets the invitation link from %s to %s without asking who is signed in", async (from, to) => {
  const { fetcher } = mockOwner();
  const base = fetcher.getMockImplementation();
  // The public page's own check finds the owner, so the link is still held on the way out.
  fetcher.mockImplementation((path, options) => path === "/api/session"
    ? Promise.resolve(Response.json({ id: "north", email: "north@example.test" }))
    : base ? base(path, options) : Promise.reject(new Error("Expected the harness API")));
  await create();
  await invite();
  remountRoot();
  const app = await visit(from);
  await interact(() => undefined);
  expect(storedInvitations()).toHaveLength(1);
  fetcher.mockClear();
  await interact(() => app.history.push(to));

  await vi.waitFor(() => expect(storedInvitations()).toEqual([]));
  await interact(() => undefined);
  expect(fetcher.mock.calls.map(([path]) => path)).not.toContain("/api/session");
});

it("asks nothing on a public page when the tab holds no link", async () => {
  const fetcher = mockApi(() => Response.json({}));
  await visit("/privacy");
  await vi.waitFor(() => expect(heading()).toContain("Privacy"));
  await interact(() => undefined);

  expect(fetcher.mock.calls.map(([path]) => path)).not.toContain("/api/session");
});

it("keeps nothing from an invitation that finishes after the owner left", async () => {
  const { hold } = mockOwner();
  const release = hold();
  await create();
  await invite();
  expect(button("Skip")?.disabled).toBe(true);
  await interact(() => link("Home")?.click());
  await interact(release);

  expect(storedInvitations()).toEqual([]);
  expect(container.textContent).not.toContain("Invitation link generated.");
});

it.each([
  ["a member", { membership: { ...first.membership, role: "member" as const } }, openSetup],
  ["a repeat of setup", {}, { ...openSetup, repeat: true }],
])("shows no owner steps to %s whose history still says they created it", async (_, over, setup) => {
  mockOwner(over, setup);
  const app = await visit("/c/" + first.slug + "/home");
  await interact(() => void app.navigate({ to: "/c/$slug/setup", params: { slug: first.slug }, state: { createdCommunity: first.id } }));

  await vi.waitFor(() => expect(heading()).toBe("Profile Photo"));
  expect(container.textContent).not.toContain("Community created");
  expect(container.textContent).not.toContain("Plan your first meetup");
});

it.each([
  ["/meetups/series/" + meetupId, false],
  ["/meetups/quick-invites", false],
  ["/meetups/" + meetupId, true],
])("returns to setup after %s only for a saved proposal", async (page, returns) => {
  mockOwner();
  const app = await visit("/c/" + first.slug + "/home");
  await interact(() => void app.navigate({ to: "/c/$slug/meetups/new", params: { slug: first.slug }, state: { setupReturn: { slug: first.slug } } }));
  await interact(() => app.history.push("/c/" + first.slug + page));

  await vi.waitFor(() => expect(app.state.location.pathname).toBe("/c/" + first.slug + (returns ? "/setup" : page)));
});

const preview = { name: "Elsewhere", purpose: "Walks.", guidelines: "Be kind." };

it.each([
  ["another account opens an invitation here", () => Response.json(preview, { headers: { "x-folkstead-account": "south" } })],
  ["the invitation opens signed out", (path: string) => path.endsWith("/enrollment") ? Response.json(preview) : new Response(null, { status: 401 })],
])("forgets the invitation link when %s", async (_, answer) => {
  mockOwner();
  await create();
  await invite();
  remountRoot();
  mockApi(answer);
  await visit("/invitations/another-link");

  await vi.waitFor(() => expect(container.textContent).toContain("Elsewhere"));
  expect(storedInvitations()).toEqual([]);
});

const demoted = { membership: { ...first.membership, role: "member" as const } };

it.each([
  ["Home", "/home", demoted, openSetup],
  ["Home", "/home", {}, { ...openSetup, repeat: true }],
  ["setup", "/setup", demoted, openSetup],
  ["setup", "/setup", {}, { ...openSetup, repeat: true }],
])("forgets the invitation link when %s finds it is no longer the owner's first setup (%#)", async (_, page, over, setup) => {
  mockOwner();
  await create();
  await invite();
  remountRoot();
  mockOwner(over, setup);
  await visit("/c/" + first.slug + page);

  await vi.waitFor(() => expect(storedInvitations()).toEqual([]));
});
