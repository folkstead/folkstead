import { expect, it } from "vitest";
import { container, visit, element, first, mockApi } from "../../journey-harness";

const membershipId = "10000000-0000-4000-8000-000000000002";
const selfProfile = { revision: 1, membershipId, displayName: "North at the table", photoVersion: null, fields: [], layout: { sections: [] }, inactiveEntries: [], celebration: null };
const communityApi = "/api/communities/" + first.id;

function mockProfile(features: string[]) {
  return mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json({ ...first, features });
    if (url === communityApi + "/profile-dates/me") return Response.json(selfProfile);
    if (url === communityApi + "/available-to-call/me") return Response.json({ on: true, hasUsualTimes: true });
    if (url === communityApi + "/member-since-sharing/me") return Response.json({ shown: true });
    if (url === communityApi + "/attendance-sharing/me") return Response.json({ shown: false });
    return new Response(null, { status: 404 });
  });
}
const requested = (fetcher: ReturnType<typeof mockProfile>, path: string) => fetcher.mock.calls.some(([url]) => url === communityApi + path);
const headings = () => Array.from(container.querySelectorAll("h2")).map((heading) => heading.textContent);

it.each([{ features: ["members-directory", "meetups"] }, { features: ["members-directory"] }])(
  "keeps core Privacy and skips attendance while Attendee Names is off with $features", async ({ features }) => {
    const fetcher = mockProfile(features);
    await visit("/c/sunday-table/profile");
    expect(requested(fetcher, "/attendance-sharing/me")).toBe(false);
    expect(headings().filter((h) => h === "Privacy")).toHaveLength(1);
    expect(container.textContent).toContain("Show when I joined this community");
    expect(container.textContent).not.toContain("Show my name on Meetups I’m attending");
  },
);

it("leaves out and never loads Available to Call on Edit Profile while the feature is off, but keeps Privacy", async () => {
  const fetcher = mockProfile(["members-directory", "meetups", "attendee-names"]);
  await visit("/c/sunday-table/profile");
  expect(requested(fetcher, "/available-to-call/me")).toBe(false);
  expect(headings()).not.toContain("Available to Call");
  expect(headings()).toContain("Privacy");
});

it("shows Available to Call, then Privacy, on Edit Profile while the feature is on", async () => {
  const fetcher = mockProfile(["members-directory", "meetups", "attendee-names", "available-to-call"]);
  await visit("/c/sunday-table/profile");
  expect(requested(fetcher, "/available-to-call/me")).toBe(true);
  const shown = headings();
  expect(shown).toContain("Available to Call");
  expect(shown.indexOf("Available to Call")).toBeLessThan(shown.indexOf("Privacy"));
});

it("shows the Privacy section on the member's own profile with the saved setting", async () => {
  const fetcher = mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === communityApi + "/profile-dates/me") return Response.json(selfProfile);
    if (url === communityApi + "/available-to-call/me") return Response.json({ on: false, hasUsualTimes: false });
    if (url === communityApi + "/member-since-sharing/me") return Response.json({ shown: true });
    if (url === communityApi + "/attendance-sharing/me") return Response.json({ shown: false });
    return new Response(null, { status: 404 });
  });
  await visit("/c/sunday-table/profile#privacy");
  const section = element("section#privacy", HTMLElement);
  expect(section.querySelector("h2")?.textContent).toBe("Privacy");
  expect(container.querySelectorAll("section#privacy")).toHaveLength(1);
  expect(element("section#privacy input[name=showMemberSince]", HTMLInputElement).checked).toBe(true);
  expect(element("section#privacy input[name=showAttendance]", HTMLInputElement).checked).toBe(false);
  expect(container.textContent).toContain("Show my name on Meetups I’m attending");
  expect(fetcher.mock.calls.some(([url]) => url === communityApi + "/attendance-sharing/me")).toBe(true);
});
