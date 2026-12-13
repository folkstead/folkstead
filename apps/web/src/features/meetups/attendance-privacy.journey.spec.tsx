import { expect, it } from "vitest";
import { container, visit, element, first, mockApi } from "../../journey-harness";

const membershipId = "10000000-0000-4000-8000-000000000002";
const selfProfile = { revision: 1, membershipId, displayName: "North at the table", photoVersion: null, fields: [], layout: { sections: [] }, inactiveEntries: [], celebration: null };
const communityApi = "/api/communities/" + first.id;

it("shows the Privacy section on the member's own profile with the saved setting", async () => {
  const fetcher = mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === communityApi + "/profile-dates/me") return Response.json(selfProfile);
    if (url === communityApi + "/available-to-call/me") return Response.json({ on: false, hasUsualTimes: false });
    if (url === communityApi + "/attendance-sharing/me") return Response.json({ shown: false });
    return new Response(null, { status: 404 });
  });
  await visit("/c/sunday-table/profile#privacy");
  const section = element("section#privacy", HTMLElement);
  expect(section.querySelector("h2")?.textContent).toBe("Privacy");
  expect(element("section#privacy input[type=checkbox]", HTMLInputElement).checked).toBe(false);
  expect(container.textContent).toContain("Show my name on Meetups I’m attending");
  expect(fetcher.mock.calls.some(([url]) => url === communityApi + "/attendance-sharing/me")).toBe(true);
});
