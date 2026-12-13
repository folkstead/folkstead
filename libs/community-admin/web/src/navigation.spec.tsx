import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Community } from "@folkstead/contracts/community";
import { NoticeContext } from "#platform/web";
import { NavigationPage, NavigationPreview, reorder } from "./navigation";

const community: Community = {
  id: "635e6d96-edfa-417a-976d-5e7df718e19f", slug: "sunday-table", name: "Sunday Table", purpose: "", guidelines: "", theme: "clay", timeZone: "UTC",
  hasLogo: false, features: ["members-directory", "discussions", "meetups", "chat"], membership: { displayName: "North", role: "owner" },
};
const path = "/api/communities/" + community.id + "/settings/navigation";

const notice = vi.fn<(message: string) => void>();
const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;
let fetcher: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

async function show(element: ReactNode, respond: () => Response = () => Response.json(community)) {
  fetcher = vi.fn<typeof fetch>(() => Promise.resolve(respond()));
  vi.stubGlobal("fetch", fetcher);
  const router = createRouter({ routeTree: createRootRoute({ component: () => <NoticeContext.Provider value={notice}>{element}</NoticeContext.Provider> }), history: createMemoryHistory() });
  await act(async () => {
    root.render(<RouterProvider router={router} />);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

const text = () => container.textContent ?? "";
function named(name: string) {
  const found = Array.from(container.querySelectorAll("button")).find((candidate) => candidate.getAttribute("aria-label") === name || candidate.textContent?.trim() === name);
  if (!found) throw new Error("Missing button " + name);
  return found;
}
async function click(name: string) {
  const target = named(name);
  await act(async () => { target.click(); await new Promise((resolve) => setTimeout(resolve, 20)); });
}
const rows = () => Array.from(container.querySelectorAll("ol.navigation-list > li"));
const labels = () => rows().map((row) => row.querySelector(".navigation-name")?.textContent);
const placementOf = (label: string) => rows().find((row) => row.querySelector(".navigation-name")?.textContent === label)?.querySelector(".navigation-placement")?.textContent;
const status = () => container.querySelector("[role=status]")?.textContent;
const preview = () => container.querySelector("section[aria-labelledby]")?.textContent ?? "";
const patches = () => fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH").map(([target, init]) => ({
  target, body: typeof init?.body === "string" ? JSON.parse(init.body) as unknown : undefined,
}));

const owner = community;
const sample = { ...community, tabOrder: ["profile", "members", "chat"] };

describe("Navigation page", () => {
  it("lists every tab in record order with Home and Admin fixed and the placement of each", async () => {
    await show(<NavigationPage community={owner} />);
    expect(container.querySelector("h1")?.textContent).toBe("Navigation");
    expect(labels()).toEqual(["Home", "Meetups", "Chat", "Discussions", "Members", "Profile", "Admin"]);
    expect(placementOf("Home")).toBe("Phone bar");
    expect(placementOf("Meetups")).toBe("Phone bar");
    expect(placementOf("Chat")).toBe("Phone bar");
    expect(placementOf("Discussions")).toBe("Under More");
    expect(placementOf("Profile")).toBe("Under More");
    expect(rows()[0]?.textContent).toContain("Always first");
    expect(rows()[6]?.textContent).toContain("Always last");
    expect(rows()[0]?.querySelector("button")).toBeNull();
    expect(rows()[6]?.querySelector("button")).toBeNull();
    expect(container.querySelector<HTMLButtonElement>("button[type=submit]")?.disabled).toBe(true);
  });

  it("honours the stored order on load", async () => {
    await show(<NavigationPage community={sample} />);
    expect(labels()).toEqual(["Home", "Profile", "Members", "Chat", "Meetups", "Discussions", "Admin"]);
    expect(placementOf("Members")).toBe("Phone bar");
    expect(placementOf("Chat")).toBe("Under More");
  });

  it("does not list Members when the directory is off", async () => {
    await show(<NavigationPage community={{ ...owner, features: ["discussions", "meetups", "chat"] }} />);
    expect(labels()).toEqual(["Home", "Meetups", "Chat", "Discussions", "Profile", "Admin"]);
  });

  it("lists neither Discussions nor a gap when it is off, and saves only the shown ids", async () => {
    await show(<NavigationPage community={{ ...owner, features: ["members-directory", "meetups", "chat"], tabOrder: ["discussions", "members"] }} />);
    expect(labels()).toEqual(["Home", "Members", "Meetups", "Chat", "Profile", "Admin"]);
    expect(container.querySelector('li[data-area="discussions"]')).toBeNull();
    await click("Move Profile up");
    await click("Save changes");
    expect(patches()).toEqual([{
      target: path,
      body: { order: ["members", "meetups", "profile", "chat"], expectedOrder: ["members", "meetups", "chat", "profile"] },
    }]);
  });

  it("moves a tab up and down, updating placements and the preview", async () => {
    await show(<NavigationPage community={owner} />);
    await click("Move Discussions up");
    expect(labels()).toEqual(["Home", "Meetups", "Discussions", "Chat", "Members", "Profile", "Admin"]);
    expect(placementOf("Discussions")).toBe("Phone bar");
    expect(placementOf("Chat")).toBe("Under More");
    expect(preview()).toContain("Under More: Chat, Members, Profile.");
    await click("Move Discussions down");
    expect(labels()).toEqual(["Home", "Meetups", "Chat", "Discussions", "Members", "Profile", "Admin"]);
    expect(container.querySelector<HTMLButtonElement>("button[type=submit]")?.disabled).toBe(true);
  });

  it("disables Move up on the first movable tab and Move down on the last", async () => {
    await show(<NavigationPage community={owner} />);
    expect(named("Move Meetups up").disabled).toBe(true);
    expect(named("Move Meetups down").disabled).toBe(false);
    expect(named("Move Profile down").disabled).toBe(true);
    expect(named("Move Profile up").disabled).toBe(false);
  });

  it("keeps focus on the moved tab, on the other button at an end", async () => {
    await show(<NavigationPage community={owner} />);
    await click("Move Discussions up");
    expect(document.activeElement).toBe(named("Move Discussions up"));
    await click("Move Discussions up");
    expect(labels()[1]).toBe("Discussions");
    expect(document.activeElement).toBe(named("Move Discussions down"));
    await click("Move Discussions down");
    expect(document.activeElement).toBe(named("Move Discussions down"));
    await click("Move Members down");
    expect(labels()[5]).toBe("Members");
    expect(document.activeElement).toBe(named("Move Members up"));
  });

  it("announces each move with its position and placement, even when repeated", async () => {
    await show(<NavigationPage community={owner} />);
    await click("Move Chat up");
    expect(status()).toBe("Chat moved up. Position 1 of 5. On the phone bar.");
    await click("Move Discussions up");
    expect(status()).toBe("Discussions moved up. Position 2 of 5. On the phone bar.");
    await click("Move Discussions down");
    expect(status()).toBe("Discussions moved down. Position 3 of 5. Under More.");
    const before = status();
    await click("Move Discussions up");
    await click("Move Discussions down");
    expect(status()).toBe(before);
  });

  it("previews the phone bar and says which tabs are under More", async () => {
    await show(<NavigationPage community={sample} />);
    expect(container.querySelector("h2")?.textContent).toBe("Phone bar preview");
    const bar = container.querySelector("ul.navigation-bar");
    expect(bar?.getAttribute("aria-label")).toBe("Phone bar");
    expect(bar?.closest("[aria-hidden]")).toBeNull();
    expect(Array.from(bar?.children ?? [], (item) => item.tagName + item.textContent)).toEqual(["LIHome", "LIProfile", "LIMembers", "LIMore"]);
    expect(bar?.querySelector("a, button, [tabindex]")).toBeNull();
    expect(preview()).toContain("Under More: Chat, Meetups, Discussions.");
    expect(preview()).toContain("Only owners see Admin");
  });

  it("has no More in the preview when members see three tabs or fewer", async () => {
    await show(<NavigationPreview tabs={[{ area: "home", label: "Home" }, { area: "chat", label: "Chat" }, { area: "profile", label: "Profile" }]} />);
    expect(Array.from(container.querySelectorAll(".navigation-bar > *"), (item) => item.textContent)).toEqual(["Home", "Chat", "Profile"]);
    expect(text()).toContain("Every tab fits on the phone bar, so there is no More.");
  });

  it("saves the arranged order with the order that was shown", async () => {
    await show(<NavigationPage community={owner} />);
    await click("Move Profile up");
    await click("Save changes");
    expect(patches()).toEqual([{
      target: path,
      body: { order: ["meetups", "chat", "discussions", "profile", "members"], expectedOrder: ["meetups", "chat", "discussions", "members", "profile"] },
    }]);
    expect(notice).toHaveBeenCalledWith("Navigation saved.");
  });

  it("shows the conflict message with a reload when the order changed meanwhile", async () => {
    await show(<NavigationPage community={owner} />, () => Response.json({ code: "COMMUNITY_SETTINGS_CONFLICT" }, { status: 409 }));
    await click("Move Profile up");
    await click("Save changes");
    expect(text()).toContain("These settings changed while you were editing.");
    expect(named("Discard draft and reload")).toBeTruthy();
    expect(named("Move Chat up").disabled).toBe(true);
  });
});

describe("reorder", () => {
  it("moves an item to a new index and leaves the input alone", () => {
    const order = ["a", "b", "c", "d"];
    expect(reorder(order, 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(reorder(order, 3, 1)).toEqual(["a", "d", "b", "c"]);
    expect(reorder(order, 1, 1)).toEqual(order);
    expect(reorder(order, 9, 0)).toEqual(order);
    expect(order).toEqual(["a", "b", "c", "d"]);
  });
});
