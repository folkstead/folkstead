import { expect, it } from "vitest";
import { container, visit, interact, button, select, mockStaff, remountRoot, element } from "../../journey-harness";

const communityId = "635e6d96-edfa-417a-976d-5e7df718e19f";
const otherId = "f2bc488f-2120-4b20-b00d-cf188761c507";
const detailPath = "/api/staff/communities/" + communityId;

const list = {
  communities: [
    { id: communityId, name: "Sunday Table", slug: "sunday-table", plan: "standard", overrides: 1 },
    { id: otherId, name: "Morning Grove", slug: "morning-grove", plan: "plus", overrides: 0 },
    { id: "9d3a3f3e-5d5b-4a6b-8f4e-1b1c2d3e4f50", name: "Odd Plan", slug: "odd-plan", plan: "legacy", overrides: 3 },
  ],
};

const before = {
  id: communityId, name: "Sunday Table", slug: "sunday-table", plan: "standard",
  features: [{ id: "members-directory", availability: "follow" }], changes: [],
};
const after = {
  ...before, plan: "plus", features: [{ id: "members-directory", availability: "unavailable", locked: "plan" }],
  changes: [
    { id: "b", at: "2026-12-13T10:00:00.000Z", by: "Staff Sam", kind: "availability", featureId: "members-directory", from: "follow", to: "unavailable" },
    { id: "a", at: "2026-12-13T10:00:00.000Z", by: "Staff Sam", kind: "plan", featureId: null, from: "standard", to: "plus" },
  ],
};

function body(options?: RequestInit) {
  return JSON.parse(typeof options?.body === "string" ? options.body : "null") as unknown;
}

it("lists communities with their plan and how many features were changed", async () => {
  mockStaff(true, (path) => path === "/api/staff/communities" ? Response.json(list) : Response.json({}));
  await visit("/staff/communities");
  expect(container.querySelector("h1")?.textContent).toBe("Staff Communities");
  expect(container.textContent).toContain("Staff set each community’s plan and which features it can use. Each change is recorded. Staff see nothing else in the community.");
  const rows = Array.from(container.querySelectorAll(".item-rows > li"), (row) => row.textContent);
  expect(rows).toEqual(["Sunday TableStandard · 1 feature changed", "Morning GrovePlus", "Odd Planlegacy · 3 features changed"]);
  expect(container.querySelector(".item-rows a")?.getAttribute("href")).toBe("/staff/communities/" + communityId);
});

it("says when there are no communities", async () => {
  mockStaff(true, () => Response.json({ communities: [] }));
  await visit("/staff/communities");
  expect(container.textContent).toContain("No communities yet.");
});

it("gives people who are not staff the unavailable page without asking for communities", async () => {
  const fetcher = mockStaff(false);
  await visit("/staff/communities");
  expect(container.querySelector("main h1")?.textContent).toBe("This page is unavailable.");
  remountRoot();
  await visit("/staff/communities/" + communityId);
  expect(container.querySelector("main h1")?.textContent).toBe("This page is unavailable.");
  expect(fetcher.mock.calls.some(([path]) => String(path).startsWith("/api/staff/communities"))).toBe(false);
});

it("saves a plan and a feature change with the values it was showing, then shows the lock and the record", async () => {
  const patches: Array<RequestInit | undefined> = [];
  let saved = false;
  mockStaff(true, (path, options) => {
    if (path === detailPath + "/access") {
      patches.push(options);
      saved = true;
      return Response.json(after);
    }
    if (path === detailPath) return Response.json(saved ? after : before);
    return Response.json({});
  });
  await visit("/staff/communities/" + communityId);
  expect(container.querySelector("h1")?.textContent).toBe("Sunday Table");
  expect(container.querySelector(".eyebrow")?.textContent).toBe("Staff Community");
  expect(container.querySelector("main a.back-link")?.textContent).toBe("Back to Staff Communities");
  expect(container.textContent).toContain("Available to this community.");
  expect(container.textContent).toContain("No changes yet.");
  expect(button("Save changes") ?? null).toBeNull();
  const feature = element("select[name=members-directory]", HTMLSelectElement);
  expect(container.querySelector("label[for='" + feature.id + "']")?.textContent).toBe("Members Directory");
  expect(Array.from(feature.options, (option) => option.textContent)).toEqual(["Follow plan", "Available", "Not available"]);
  await interact(() => select("members-directory", "unavailable"));
  expect(container.textContent).toContain("Available to this community.");
  await interact(() => select("plan", "plus"));
  await interact(() => button("Save changes")?.click());
  expect(patches).toHaveLength(1);
  expect(body(patches[0])).toEqual({
    plan: "plus", availability: { "members-directory": "unavailable" },
    expected: { plan: "standard", availability: { "members-directory": "follow" } },
  });
  expect(container.querySelector(".toast")?.textContent).toBe("Sunday Table saved.");
  expect(container.textContent).toContain("Locked: Not included in your plan.");
  const changes = Array.from(container.querySelectorAll("section[aria-labelledby=staff-community-changes] li"), (item) => item.textContent);
  expect(changes[0]).toContain("Members Directory changed from Follow plan to Not available.");
  expect(changes[0]).toContain("Staff Sam");
  expect(changes[1]).toContain("Plan changed from Standard to Plus.");
  expect(container.textContent).not.toContain("No changes yet.");
});

it("shows the shared conflict message, and Discard draft and reload brings the latest values", async () => {
  let latest: typeof before | typeof after = before;
  mockStaff(true, (path) => {
    if (path === detailPath + "/access") {
      latest = after;
      return Response.json({ code: "COMMUNITY_SETTINGS_CONFLICT" }, { status: 409 });
    }
    if (path === detailPath) return Response.json(latest);
    return Response.json({});
  });
  await visit("/staff/communities/" + communityId);
  await interact(() => select("members-directory", "available"));
  await interact(() => button("Save changes")?.click());
  expect(container.textContent).toContain("These settings changed while you were editing.");
  expect(button("Save changes")?.disabled).toBe(true);
  await interact(() => button("Discard draft and reload")?.click());
  expect(button("Save changes")).toBeUndefined();
  expect(container.textContent).not.toContain("These settings changed while you were editing.");
  expect(element("select[name=members-directory]", HTMLSelectElement).value).toBe("unavailable");
  expect(element("select[name=plan]", HTMLSelectElement).value).toBe("plus");
  expect(container.textContent).toContain("Locked: Not included in your plan.");
});
