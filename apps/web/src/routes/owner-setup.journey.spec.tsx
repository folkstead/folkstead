import { beforeEach, expect, it } from "vitest";
import type { CommunitySetup } from "@folkstead/contracts/setup";
import { button, container, emptyPage, first, home, interact, listItem, meetupId, meetupsBase, mockApi, remountRoot, submit, visit, write } from "../journey-harness";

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

function mockOwner(over: Partial<typeof first> = {}) {
  const community = { ...first, ...over };
  let meetups: unknown[] = [];
  const fetcher = mockApi((path, options) => {
    if (path === "/api/communities" && options?.method === "POST") return Response.json(community, { status: 201 });
    if (path === "/api/communities/" + community.slug) return Response.json(community);
    if (path === invitationsPath + "/generate") return Response.json(generated, { status: 201 });
    if (path === invitationsPath) return Response.json([invitation]);
    if (path.startsWith(meetupsBase + "?")) return Response.json({ ...emptyPage, items: meetups });
    return Response.json(home());
  });
  const base = fetcher.getMockImplementation();
  fetcher.mockImplementation((path, options) => {
    if (path === setupPath && options?.method !== "POST") return Promise.resolve(Response.json(openSetup));
    return base ? base(path, options) : Promise.reject(new Error("Expected the harness API"));
  });
  return { fetcher, schedule: () => { meetups = [listItem(meetupId, "Weekly walk", { seriesId: meetupId })]; } };
}

beforeEach(() => sessionStorage.clear());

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
  mockOwner({ features: first.features.filter((feature) => !["meetups", "find-a-time", "meetup-feedback", "attendee-names"].includes(feature)) });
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
