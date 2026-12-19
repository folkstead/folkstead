import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Community } from "@folkstead/contracts/community";
import { featureRecords } from "@folkstead/contracts/features";
import type { FeatureLock, FeatureMode, FeatureRecordOf, FeatureSettings } from "@folkstead/contracts/features";
import { NoticeContext } from "#platform/web";
import { FeaturePage, FeaturesPage, hiddenReason } from "./features";

const community: Community = {
  id: "635e6d96-edfa-417a-976d-5e7df718e19f", slug: "sunday-table", name: "Sunday Table", purpose: "", guidelines: "", theme: "clay", timeZone: "UTC",
  hasLogo: false, features: ["members-directory"], membership: { displayName: "North", role: "owner" },
};
const record = (id: string, parent: string | null, group: "main" | "extra" = "main"): FeatureRecordOf<string> => ({
  id, parent, group, default: "on", plans: "all", requires: [], contributes: {}, title: "Feature " + id.toUpperCase(),
  summary: "Summary of " + id + ".", whenOff: "Members lose " + id + ".",
});
// a (main) has b, c, d; c has c1; c1 has c2 (three deep). x is an extra.
const records = [
  record("a", null), record("b", "a"), record("c", "a"), record("d", "a"), record("c1", "c"), record("c2", "c1"), record("x", null, "extra"),
];
const settings = (modes: Record<string, FeatureMode> = {}, locks: Record<string, FeatureLock> = {}): FeatureSettings => ({
  features: records.map(({ id, default: mode }) => {
    const locked = locks[id];
    return { id, mode: modes[id] ?? mode, ...(locked ? { locked } : {}) };
  }),
});

/** The real records, every feature at its default unless a mode is given. */
const realSettings = (modes: Record<string, FeatureMode> = {}): FeatureSettings => ({
  features: featureRecords.map(({ id, default: mode }) => ({ id, mode: modes[id] ?? mode })),
});
const realRecord = (id: string) => {
  const found = featureRecords.find((candidate) => candidate.id === id);
  if (!found) throw new Error("Missing record " + id);
  return found;
};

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

async function show(element: ReactNode, respond: () => Response = () => Response.json({})) {
  fetcher = vi.fn<typeof fetch>(() => Promise.resolve(respond()));
  vi.stubGlobal("fetch", fetcher);
  const router = createRouter({ routeTree: createRootRoute({ component: () => <NoticeContext.Provider value={notice}>{element}</NoticeContext.Provider> }), history: createMemoryHistory() });
  await act(async () => {
    root.render(<RouterProvider router={router} />);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));
const text = () => container.textContent ?? "";
function button(name: string) {
  const found = Array.from(container.querySelectorAll("button")).find((candidate) => candidate.textContent?.trim() === name);
  if (!found) throw new Error("Missing button " + name);
  return found;
}
async function click(name: string) {
  const target = button(name);
  await act(async () => { target.click(); await new Promise((resolve) => setTimeout(resolve, 20)); });
}
function radio(value: string) {
  const found = container.querySelector<HTMLInputElement>(`input[type=radio][value=${value}]`);
  if (!found) throw new Error("Missing radio " + value);
  return found;
}
async function choose(value: FeatureMode) {
  await act(async () => { radio(value).click(); await Promise.resolve(); });
}
const patches = () => fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH").map(([path, init]) => ({
  path, body: typeof init?.body === "string" ? JSON.parse(init.body) as unknown : undefined,
}));
const rowFor = (title: string) => {
  const link = Array.from(container.querySelectorAll("a")).find((candidate) => candidate.querySelector(".item-title")?.textContent?.startsWith(title));
  if (!link?.parentElement) throw new Error("Missing row " + title);
  return link.parentElement;
};

describe("Features page", () => {
  it("groups top-level features into Main Areas and Extras, each linking to its page", async () => {
    await show(<FeaturesPage community={community} settings={settings()} records={records} />);
    expect(container.querySelector("h1")?.textContent).toBe("Features");
    expect(Array.from(container.querySelectorAll("h2"), (heading) => heading.textContent)).toEqual(["Main Areas", "Extras"]);
    expect(container.querySelector("a[href='/c/sunday-table/admin/features/a']")?.textContent).toContain("Feature A");
    expect(container.querySelector("a[href='/c/sunday-table/admin/features/x']")?.textContent).toContain("Feature X");
    expect(text()).toContain("Summary of a.");
  });

  it("omits a section with no features", async () => {
    await show(<FeaturesPage community={community} settings={settings()} records={records.filter(({ group }) => group === "main")} />);
    expect(Array.from(container.querySelectorAll("h2"), (heading) => heading.textContent)).toEqual(["Main Areas"]);
  });

  it("lists the real Members Directory under Main Areas with its own choice", async () => {
    await show(<FeaturesPage community={community} settings={{ features: [{ id: "members-directory", mode: "off" }] }} />);
    expect(rowFor("Members Directory").textContent).toContain("Off");
    expect(featureRecords.some(({ id }) => id === "members-directory")).toBe(true);
  });

  it("shows an On or Off chip for each feature's own choice", async () => {
    await show(<FeaturesPage community={community} settings={settings({ a: "off", x: "off" })} records={records} />);
    expect(rowFor("Feature A").querySelector(".chip")?.textContent).toBe("Off");
    expect(rowFor("Feature A").querySelector(".chip")?.getAttribute("data-tone")).toBeNull();
    expect(rowFor("Feature X").querySelector(".chip")?.textContent).toBe("Off");
  });

  it("marks a feature that is on with the success tone", async () => {
    await show(<FeaturesPage community={community} settings={settings()} records={records} />);
    expect(rowFor("Feature X").querySelector(".chip")?.textContent).toBe("On");
    expect(rowFor("Feature X").querySelector(".chip")?.getAttribute("data-tone")).toBe("success");
  });

  it("counts sub-features that are on, expands and collapses them, and nests to any depth", async () => {
    await show(<FeaturesPage community={community} settings={settings({ d: "off" })} records={records} />);
    const toggle = rowFor("Feature A").querySelector("button");
    expect(toggle?.textContent).toBe("Sub-features, 2 of 3 on");
    expect(toggle?.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector("a[href$='/features/b']")).toBeNull();
    await click("Sub-features, 2 of 3 on");
    expect(button("Sub-features, 2 of 3 on").getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector("a[href$='/features/b']")).not.toBeNull();
    expect(container.querySelector("a[href$='/features/c1']")).toBeNull();
    const controls = button("Sub-features, 2 of 3 on").getAttribute("aria-controls");
    expect(controls && document.getElementById(controls)).not.toBeNull();
    await click("Sub-features, 1 of 1 on");
    expect(container.querySelector("a[href$='/features/c1']")).not.toBeNull();
    const nested = rowFor("Feature C1").querySelector("button");
    await act(async () => { nested?.click(); await new Promise((resolve) => setTimeout(resolve, 20)); });
    expect(container.querySelector("a[href$='/features/c2']")).not.toBeNull();
    await click("Sub-features, 2 of 3 on");
    expect(container.querySelector("a[href$='/features/b']")).toBeNull();
  });

  it("says a sub-feature is hidden while an ancestor is off, and still shows its own choice", async () => {
    await show(<FeaturesPage community={community} settings={settings({ a: "off" })} records={records} />);
    await click("Sub-features, 3 of 3 on");
    expect(rowFor("Feature B").textContent).toContain("Hidden while Feature A is off.");
    expect(rowFor("Feature B").querySelector(".chip")?.textContent).toBe("On");
    expect(rowFor("Feature A").querySelector("a")?.textContent).not.toContain("Hidden while");
  });
});

describe("Locked features", () => {
  const lockedRow = (title: string) => {
    const item = Array.from(container.querySelectorAll("li")).find((candidate) => candidate.querySelector(".item-title")?.textContent?.startsWith(title));
    if (!item) throw new Error("Missing row " + title);
    return item;
  };

  it.each([["release", "Coming soon"], ["plan", "Not included in your plan"]] as const)("shows a %s lock as text, not a link", async (lock, reason) => {
    await show(<FeaturesPage community={community} settings={settings({}, { x: lock })} records={records} />);
    const row = lockedRow("Feature X");
    expect(row.querySelector("a")).toBeNull();
    expect(row.querySelector("svg")).toBeNull();
    expect(row.querySelector(".chip")?.textContent).toBe("Locked");
    expect(row.textContent).toContain("Summary of x.");
    expect(row.textContent).toContain(reason);
    expect(container.querySelector("a[href$='/features/x']")).toBeNull();
    expect(container.querySelector("a[href$='/features/a']")).not.toBeNull();
  });

  it("keeps a locked feature in its place in the list", async () => {
    await show(<FeaturesPage community={community} settings={settings({}, { a: "plan" })} records={records} />);
    const titles = Array.from(container.querySelectorAll(".feature-list .item-title"), (title) => title.textContent);
    expect(titles[0]).toContain("Feature A");
    expect(titles[1]).toContain("Feature X");
  });

  it("gives a child of a locked parent its own choice and link, hidden while the parent is unavailable", async () => {
    await show(<FeaturesPage community={community} settings={settings({}, { a: "plan" })} records={records} />);
    await click("Sub-features, 3 of 3 on");
    expect(rowFor("Feature B").textContent).toContain("Hidden while Feature A is unavailable.");
    expect(rowFor("Feature B").querySelector(".chip")?.textContent).toBe("On");
    expect(rowFor("Feature B").querySelector("a")?.getAttribute("href")).toBe("/c/sunday-table/admin/features/b");
  });

  it("does not count a locked sub-feature as on", async () => {
    await show(<FeaturesPage community={community} settings={settings({}, { b: "release" })} records={records} />);
    expect(rowFor("Feature A").querySelector("button")?.textContent).toBe("Sub-features, 2 of 3 on");
    await click("Sub-features, 2 of 3 on");
    expect(lockedRow("Feature B").textContent).toContain("Coming soon");
    expect(lockedRow("Feature B").querySelector("a")).toBeNull();
  });
});

describe("Feature page", () => {
  it.each([["release", "Coming soon"], ["plan", "Not included in your plan"]] as const)("shows a %s lock with the reason and no form", async (lock, reason) => {
    await show(<FeaturePage community={community} record={records[0] ?? record("a", null)} mode="on" locked={lock} />);
    expect(container.querySelector("h1")?.textContent).toBe("Feature A");
    expect(text()).toContain("Feature A is locked.");
    expect(text()).toContain(reason);
    expect(text()).toContain("Your community’s choice is kept and returns when the feature is available.");
    expect(container.querySelector("form")).toBeNull();
    expect(container.querySelector("input")).toBeNull();
    expect(container.querySelector("button")).toBeNull();
  });

  it("says a feature under a locked parent is hidden while it is unavailable, and keeps the form", async () => {
    const child = records[1] ?? record("b", "a");
    await show(<FeaturePage community={community} record={child} mode="on" ancestorLocked="Feature A" />);
    expect(text()).toContain("Hidden while Feature A is unavailable. Your choice here is kept.");
    expect(radio("on").checked).toBe(true);
  });
});

describe("Feature page form", () => {
  const page = (id: string, mode: FeatureMode, ancestorOff?: string) => {
    const found = records.find((candidate) => candidate.id === id);
    if (!found) throw new Error("Missing record");
    return <FeaturePage community={community} record={found} mode={mode} {...(ancestorOff ? { ancestorOff } : {})} />;
  };
  const path = (id: string) => "/api/communities/" + community.id + "/features/" + id;

  it("shows the title, the choice, what turning it off does, and who it is hidden by", async () => {
    await show(page("b", "on", "Feature A"));
    expect(container.querySelector("h1")?.textContent).toBe("Feature B");
    expect(radio("on").checked).toBe(true);
    expect(text()).toContain("Members lose b. Nothing is deleted, and turning it on again brings everything back.");
    expect(text()).toContain("Hidden while Feature A is off. Your choice here is kept.");
    expect(container.querySelector<HTMLButtonElement>("button[type=submit]")?.disabled).toBe(true);
  });

  it("turns a feature on directly, naming the way it went", async () => {
    await show(page("a", "off"), () => Response.json({ id: "a", mode: "on" }));
    await choose("on");
    await click("Save changes");
    expect(patches()).toEqual([{ path: path("a"), body: { mode: "on", expectedMode: "off" } }]);
    expect(notice).toHaveBeenCalledWith("Feature A turned on.");
  });

  it("asks before turning a main area off, saves nothing until confirmed, and keeps the draft on Cancel", async () => {
    await show(page("a", "on"), () => Response.json({ id: "a", mode: "off" }));
    await choose("off");
    await click("Save changes");
    expect(patches()).toEqual([]);
    expect(text()).toContain("Turn off Feature A?");
    expect(text()).toContain("Members lose a.");
    expect(text()).toContain("Nothing is deleted, and turning it on again brings everything back. Members are not notified.");
    expect(document.activeElement?.textContent).toBe("Turn off Feature A");
    expect(container.querySelector("button[type=submit]")).toBeNull();
    await click("Cancel");
    expect(patches()).toEqual([]);
    expect(radio("off").checked).toBe(true);
    expect(text()).not.toContain("Turn off Feature A?");
    expect(document.activeElement?.textContent).toBe("Save changes");
    await click("Save changes");
    await click("Turn off Feature A");
    expect(patches()).toEqual([{ path: path("a"), body: { mode: "off", expectedMode: "on" } }]);
    expect(notice).toHaveBeenCalledWith("Feature A turned off.");
    await settle();
    expect(text()).not.toContain("Turn off Feature A?");
  });

  it("asks before turning Chat off, naming what members lose and that nothing is deleted", async () => {
    const chat = featureRecords.find(({ id }) => id === "chat");
    if (!chat) throw new Error("Missing the Chat record");
    expect(chat.group).toBe("main");
    await show(<FeaturePage community={community} record={chat} mode="on" />, () => Response.json({ id: "chat", mode: "off" }));
    await choose("off");
    await click("Save changes");
    expect(patches()).toEqual([]);
    expect(text()).toContain("Turn off Chat?");
    expect(text()).toContain("Members no longer see the Chat tab, Community Chat, Announcements, or direct messages");
    expect(text()).toContain("Nothing is deleted, and turning it on again brings everything back. Members are not notified.");
    await click("Turn off Chat");
    expect(patches()).toEqual([{ path: path("chat"), body: { mode: "off", expectedMode: "on" } }]);
    expect(notice).toHaveBeenCalledWith("Chat turned off.");
  });

  it.each(["x", "b"])("turns %s off without asking, because it is an extra or a sub-feature", async (id) => {
    await show(page(id, "on"), () => Response.json({ id, mode: "off" }));
    await choose("off");
    await click("Save changes");
    expect(text()).not.toContain("Turn off");
    expect(patches()).toEqual([{ path: path(id), body: { mode: "off", expectedMode: "on" } }]);
  });

  it("shows the conflict message and closes the confirmation when the choice changed meanwhile", async () => {
    await show(page("a", "on"), () => Response.json({ code: "COMMUNITY_SETTINGS_CONFLICT" }, { status: 409 }));
    await choose("off");
    await click("Save changes");
    await click("Turn off Feature A");
    expect(text()).toContain("These settings changed while you were editing.");
    expect(text()).not.toContain("Turn off Feature A?");
    expect(button("Discard draft and reload")).toBeTruthy();
  });
});

describe("Features under Chat", () => {
  const chatChildren = ["Announcements", "Direct Messages", "Photos in Community Chat", "Join Notices", "Attendance Notices", "Celebrations", "Daily Tip", "Daily Roundup"];

  it("lists the whole tree under Chat in order, with the right chips and scheduled posts off by default", async () => {
    await show(<FeaturesPage community={community} settings={realSettings()} />);
    expect(rowFor("Chat").querySelector("button")?.textContent).toBe("Sub-features, 5 of 8 on");
    await click("Sub-features, 5 of 8 on");
    const titles = Array.from(rowFor("Chat").querySelectorAll(".feature-sub-list > ul > li > a .item-title"), (title) => title.firstChild?.textContent);
    expect(titles).toEqual(chatChildren);
    const chips = Object.fromEntries(chatChildren.map((title) => [title, rowFor(title).querySelector(".chip")?.textContent]));
    expect(chips).toEqual({ Announcements: "On", "Direct Messages": "On", "Photos in Community Chat": "On", "Join Notices": "On", "Attendance Notices": "On", Celebrations: "Off", "Daily Tip": "Off", "Daily Roundup": "Off" });
  });

  it("keeps daily post settings out of delegated settings while other Chat switches remain available", async () => {
    const admin: Community = {
      ...community,
      membership: {
        displayName: "North", role: "admin",
        adminPermissions: { settings: true, announcements: true, profileFields: true, activityLog: true, removeMembers: true, memberReminders: true, addMembers: true },
      },
    };
    await show(<FeaturesPage community={admin} settings={realSettings()} />);
    await click("Sub-features, 5 of 6 on");
    expect(rowFor("Celebrations")).toBeTruthy();
    expect(rowFor("Chat").querySelector("a[href$='/features/daily-tip'], a[href$='/features/daily-roundup']")).toBeNull();
  });

  it("expands the third level under Direct Messages", async () => {
    await show(<FeaturesPage community={community} settings={realSettings()} />);
    await click("Sub-features, 5 of 8 on");
    expect(container.querySelector("a[href$='/features/direct-message-photos']")).toBeNull();
    const nested = rowFor("Direct Messages").querySelector("button");
    expect(nested?.textContent).toBe("Sub-features, 1 of 1 on");
    await act(async () => { nested?.click(); await new Promise((resolve) => setTimeout(resolve, 20)); });
    expect(rowFor("Photos in Direct Messages").querySelector(".chip")?.textContent).toBe("On");
    expect(rowFor("Photos in Direct Messages").textContent).not.toContain("Hidden while");
  });

  it("shows a child's own choice and says it is hidden while Chat is off", async () => {
    await show(<FeaturesPage community={community} settings={realSettings({ chat: "off", "join-notices": "off" })} />);
    await click("Sub-features, 4 of 8 on");
    expect(rowFor("Join Notices").querySelector(".chip")?.textContent).toBe("Off");
    expect(rowFor("Announcements").querySelector(".chip")?.textContent).toBe("On");
    expect(rowFor("Announcements").textContent).toContain("Hidden while Chat is off.");
    expect(rowFor("Celebrations").textContent).toContain("Hidden while Chat is off.");
  });

  it("says Attendance Notices needs Meetups, and is not hidden while Meetups is on", async () => {
    await show(<FeaturesPage community={community} settings={realSettings()} />);
    await click("Sub-features, 5 of 8 on");
    expect(rowFor("Attendance Notices").textContent).toContain("Needs Meetups.");
    expect(rowFor("Attendance Notices").textContent).not.toContain("Hidden while");
    expect(rowFor("Announcements").textContent).not.toContain("Needs");
  });

  it("hides Attendance Notices while Meetups is off, keeping its own choice", async () => {
    await show(<FeaturesPage community={community} settings={realSettings({ meetups: "off" })} />);
    await click("Sub-features, 5 of 8 on");
    expect(rowFor("Attendance Notices").textContent).toContain("Needs Meetups. Hidden while Meetups is off.");
    expect(rowFor("Attendance Notices").querySelector(".chip")?.textContent).toBe("On");
    expect(rowFor("Join Notices").textContent).not.toContain("Hidden while");
  });

  it("names a locked required feature as unavailable", () => {
    const settings: FeatureSettings = { features: realSettings().features.map((feature) => feature.id === "meetups" ? { ...feature, locked: "plan" } : feature) };
    expect(hiddenReason(settings, realRecord("attendance-notices"))).toEqual({ parent: realRecord("meetups"), locked: true });
  });

  it("finds the nearest ancestor through three levels", () => {
    expect(hiddenReason(realSettings({ chat: "off" }), realRecord("direct-message-photos"))?.parent.id).toBe("chat");
    expect(hiddenReason(realSettings({ "direct-messages": "off" }), realRecord("direct-message-photos"))?.parent.id).toBe("direct-messages");
    expect(hiddenReason(realSettings(), realRecord("direct-message-photos"))).toBeUndefined();
  });

  it.each(featureRecords.filter(({ parent }) => parent === "chat" || parent === "direct-messages"))("shows the page for $title with what turning it off does", async (record) => {
    await show(<FeaturePage community={community} record={record} mode={record.default} />);
    expect(container.querySelector("h1")?.textContent).toBe(record.title);
    expect(text()).toContain(record.whenOff);
    expect(radio(record.default).checked).toBe(true);
  });

  it("shows Needs Meetups and the hidden line on the Attendance Notices page", async () => {
    await show(<FeaturePage community={community} record={realRecord("attendance-notices")} mode="on" needs="Meetups" ancestorOff="Meetups" />);
    expect(text()).toContain("Needs Meetups.");
    expect(text()).toContain("Hidden while Meetups is off. Your choice here is kept.");
  });

  it("shows Hidden while Chat is off on a child's page", async () => {
    await show(<FeaturePage community={community} record={realRecord("celebrations")} mode="off" ancestorOff="Chat" />);
    expect(text()).toContain("Hidden while Chat is off. Your choice here is kept.");
    expect(radio("off").checked).toBe(true);
  });
});
