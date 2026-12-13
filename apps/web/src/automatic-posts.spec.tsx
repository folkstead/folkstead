import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { router } from "./router";

vi.mock("better-auth/client", () => ({ createAuthClient: () => ({ signUp: { email: vi.fn() }, sendVerificationEmail: vi.fn(), signOut: vi.fn() }) }));
vi.mock("virtual:folkstead-changelog", () => ({ default: [] }));

const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const communityId = "635e6d96-edfa-417a-976d-5e7df718e19f";
const owner = {
  id: communityId, slug: "sunday-table", name: "Sunday Table", purpose: "Share food.", guidelines: "Make room for everyone.",
  theme: "clay", timeZone: "Pacific/Auckland", hasLogo: false, features: ["members-directory", "meetups", "find-a-time"], membership: { displayName: "North", role: "owner" },
};
const settings = "/api/communities/" + communityId + "/settings/";
const celebrationsPath = "/api/communities/" + communityId + "/profile-dates/celebrations";
const soberDate = "10000000-0000-4000-8000-0000000000a1";
const startDate = "10000000-0000-4000-8000-0000000000a2";
const noCelebrations = { celebrations: "off", fieldId: null, fields: [{ id: soberDate, name: "Sober Date" }, { id: startDate, name: "Start Date" }] };

type Call = { method: string; path: string; body: unknown };
type Reply = Response | object | (() => Response);

function mockApi(routes: Record<string, Reply>) {
  const calls: Call[] = [];
  const table = new Map<string, Reply>(Object.entries({ "GET /api/session": { email: "north@example.test" }, "GET /api/communities/sunday-table": owner, ...routes }));
  vi.stubGlobal("fetch", vi.fn((input: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    calls.push({ method, path: input, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
    const entry = table.get(method + " " + input.split("?")[0]);
    if (entry === undefined) return Promise.resolve(new Response(null, { status: 404 }));
    if (typeof entry === "function") return Promise.resolve(entry());
    return Promise.resolve(entry instanceof Response ? entry : Response.json(entry));
  }));
  return calls;
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

async function visit(path: string) {
  const app = createRouter({ ...router.options, history: createMemoryHistory({ initialEntries: [path] }) });
  await act(() => Promise.resolve(root.render(<RouterProvider router={app} />)));
  await settle();
}

async function interact(action: () => void) {
  await act(() => { action(); return Promise.resolve(); });
  await settle();
}

function submit(form: string) {
  container.querySelector(form + " button[type=submit]")?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
}

function choose(select: HTMLSelectElement | null, value: string) {
  if (!select) throw new Error("Missing select");
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(select, value);
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

const alerts = () => [...container.querySelectorAll("[role=alert]")].map((alert) => alert.textContent);

describe("the Time Zone panel on Community Details", () => {
  const form = "form[aria-labelledby=time-zone-heading]";
  const select = () => container.querySelector<HTMLSelectElement>(form + " select");

  it("shows the saved zone with the field's hint, lists UTC and the saved value, and saves with the expected zone and a toast", async () => {
    const calls = mockApi({ ["PATCH " + settings + "time-zone"]: { ...owner, timeZone: "Europe/Paris" } });
    await visit("/c/sunday-table/admin/community-details");
    expect(container.querySelector(form + " h2")?.textContent).toBe("Time Zone");
    expect(container.querySelector(form + " label")?.textContent).toBe("Community time zone");
    expect(select()?.value).toBe("Pacific/Auckland");
    expect(container.querySelector(form + " .hint")?.textContent).toBe("Decides when a day starts for Chat’s scheduled posts, and is the starting zone for new Meetups.");
    const options = [...(select()?.options ?? [])].map((option) => option.value);
    expect(options).toEqual(expect.arrayContaining(["UTC", "Pacific/Auckland", "Europe/Paris"]));
    expect(options).toEqual([...options].sort((left, right) => left.localeCompare(right)));
    expect(new Set(options).size).toBe(options.length);
    expect(container.querySelector<HTMLButtonElement>(form + " button[type=submit]")?.disabled).toBe(true);

    await interact(() => choose(select(), "Europe/Paris"));
    await interact(() => submit(form));
    expect(calls.find((call) => call.method === "PATCH")?.body).toEqual({ timeZone: "Europe/Paris", expectedTimeZone: "Pacific/Auckland" });
    expect(container.querySelector(".toast")?.textContent).toBe("Community time zone saved.");
  });

  it("includes the saved zone when the browser does not list it", async () => {
    mockApi({ "GET /api/communities/sunday-table": { ...owner, timeZone: "Etc/Unlisted" } });
    await visit("/c/sunday-table/admin/community-details");
    expect(select()?.value).toBe("Etc/Unlisted");
  });

  it("keeps the choice and offers a reload when the zone changed first", async () => {
    mockApi({ ["PATCH " + settings + "time-zone"]: () => Response.json({ code: "COMMUNITY_SETTINGS_CONFLICT" }, { status: 409 }) });
    await visit("/c/sunday-table/admin/community-details");
    await interact(() => choose(select(), "Asia/Tokyo"));
    await interact(() => submit(form));
    expect(alerts().join()).toContain("These settings changed while you were editing.");
    expect(select()?.value).toBe("Asia/Tokyo");
  });
});

describe("the Automatic Posts page", () => {
  const form = "form[aria-label='Automatic Posts']";
  const path = settings + "chat-notices";
  const radio = (name: string, value: string) => container.querySelector<HTMLInputElement>(`${form} input[name=${name}][value=${value}]`);

  it("is listed in Admin with its description", async () => {
    mockApi({});
    await visit("/c/sunday-table/admin");
    const link = [...container.querySelectorAll("nav[aria-label='Admin sections'] a")].find((item) => item.getAttribute("href")?.endsWith("/admin/automatic-posts"));
    expect(link?.textContent).toContain("Automatic Posts");
    expect(link?.textContent).toContain("Choose what Community Chat posts on its own, such as when someone joins.");
  });

  it("shows On and Off for each notice with its hint, and saves both with the expected values and a toast", async () => {
    const calls = mockApi({
      ["GET " + path]: { joinNotices: "on", attendanceNotices: "on" }, ["PATCH " + path]: { joinNotices: "off", attendanceNotices: "on" },
      ["GET " + celebrationsPath]: noCelebrations,
    });
    await visit("/c/sunday-table/admin/automatic-posts");
    expect(container.querySelector("h1")?.textContent).toBe("Automatic Posts");
    const groups = [...container.querySelectorAll(form + " fieldset")];
    expect(groups.map((group) => group.querySelector("legend")?.textContent)).toEqual(["Join notices", "Attendance notices"]);
    expect(groups.map((group) => [...group.querySelectorAll("label")].map((label) => label.textContent?.trim()))).toEqual([["On", "Off"], ["On", "Off"]]);
    expect(groups.map((group) => group.querySelector(".hint")?.textContent)).toEqual([
      "Posts a notice in Community Chat when someone joins.",
      "Posts a notice when someone says Yes to a Meetup. It names them only if they chose to share their attendance.",
    ]);
    expect(container.querySelector(form + " > .hint")?.textContent).toBe("Turning a notice off stops new ones. Notices already posted stay.");
    expect(radio("joinNotices", "on")?.checked).toBe(true);
    expect(container.querySelector<HTMLButtonElement>(form + " button[type=submit]")?.disabled).toBe(true);

    await interact(() => radio("joinNotices", "off")?.click());
    await interact(() => submit(form));
    expect(calls.find((call) => call.method === "PATCH")?.body).toEqual({
      joinNotices: "off", attendanceNotices: "on", expected: { joinNotices: "on", attendanceNotices: "on" },
    });
    expect(container.querySelector(".toast")?.textContent).toBe("Automatic posts saved.");
  });

  it("starts from the saved choices, and keeps the draft with a reload offer when they changed first", async () => {
    mockApi({
      ["GET " + path]: { joinNotices: "off", attendanceNotices: "on" }, ["GET " + celebrationsPath]: noCelebrations,
      ["PATCH " + path]: () => Response.json({ code: "COMMUNITY_SETTINGS_CONFLICT" }, { status: 409 }),
    });
    await visit("/c/sunday-table/admin/automatic-posts");
    expect(radio("joinNotices", "off")?.checked).toBe(true);
    await interact(() => radio("attendanceNotices", "off")?.click());
    await interact(() => submit(form));
    expect(alerts().join()).toContain("These settings changed while you were editing.");
    expect(radio("attendanceNotices", "off")?.checked).toBe(true);
  });

  it("is not available to a member who is not an owner", async () => {
    mockApi({ "GET /api/communities/sunday-table": { ...owner, membership: { displayName: "North", role: "member" } }, ["GET " + path]: { joinNotices: "on", attendanceNotices: "on" }, ["GET " + celebrationsPath]: noCelebrations });
    await visit("/c/sunday-table/admin/automatic-posts");
    expect(container.querySelector(form)).toBeNull();
    expect(container.querySelector("form[aria-label='Milestone Celebrations']")).toBeNull();
  });
});

describe("the Milestone Celebrations panel on Automatic Posts", () => {
  const form = "form[aria-label='Milestone Celebrations']";
  const noticesPath = settings + "chat-notices";
  const notices = { joinNotices: "on", attendanceNotices: "on" };
  const select = () => container.querySelector<HTMLSelectElement>(form + " select");
  const radio = (value: string) => container.querySelector<HTMLInputElement>(`${form} input[name=celebrations][value=${value}]`);
  const conflict = () => Response.json({ code: "COMMUNITY_SETTINGS_CONFLICT" }, { status: 409 });

  it("sits below the notices with On and Off, a Celebrated date select, and its hints", async () => {
    mockApi({ ["GET " + noticesPath]: notices, ["GET " + celebrationsPath]: noCelebrations });
    await visit("/c/sunday-table/admin/automatic-posts");
    const forms = [...container.querySelectorAll("main form")].map((item) => item.getAttribute("aria-label"));
    expect(forms).toEqual(["Automatic Posts", "Milestone Celebrations"]);
    expect(container.querySelector(form + " legend")?.textContent).toBe("Milestone celebrations");
    expect([...container.querySelectorAll(form + " fieldset label")].map((label) => label.textContent?.trim())).toEqual(["On", "Off"]);
    expect(radio("off")?.checked).toBe(true);
    expect(container.querySelector(form + " label[for]")?.textContent).toBe("Celebrated date");
    expect([...(select()?.options ?? [])].map((option) => option.textContent)).toEqual(["Choose a date", "Sober Date", "Start Date"]);
    expect(select()?.value).toBe("");
    const hints = [...container.querySelectorAll(form + " .hint")].map((hint) => hint.textContent);
    expect(hints).toContain("Posts a celebration in Community Chat on a member’s milestones in this date: weeks one to four, each month, and each year. Only members who turn it on for themselves are celebrated.");
    expect(hints).toContain("Changing the date clears members’ choices for the old one.");
    expect(container.querySelector<HTMLButtonElement>(form + " button[type=submit]")?.disabled).toBe(true);
  });

  it("saves On with the chosen date and the expected values, then confirms", async () => {
    const saved = { ...noCelebrations, celebrations: "on", fieldId: soberDate };
    const calls = mockApi({ ["GET " + noticesPath]: notices, ["GET " + celebrationsPath]: noCelebrations, ["PUT " + celebrationsPath]: saved });
    await visit("/c/sunday-table/admin/automatic-posts");
    await interact(() => radio("on")?.click());
    await interact(() => choose(select(), soberDate));
    await interact(() => submit(form));
    expect(calls.find((call) => call.method === "PUT")?.body).toEqual({
      celebrations: "on", fieldId: soberDate, expected: { celebrations: "off", fieldId: null },
    });
    expect(container.querySelector(".toast")?.textContent).toBe("Milestone celebrations saved.");
  });

  it("starts from the saved choice and saves Off while keeping the date", async () => {
    const saved = { celebrations: "on", fieldId: startDate, fields: noCelebrations.fields };
    const calls = mockApi({ ["GET " + noticesPath]: notices, ["GET " + celebrationsPath]: saved, ["PUT " + celebrationsPath]: { ...saved, celebrations: "off" } });
    await visit("/c/sunday-table/admin/automatic-posts");
    expect(radio("on")?.checked).toBe(true);
    expect(select()?.value).toBe(startDate);
    expect([...(select()?.options ?? [])].map((option) => option.textContent)).toEqual(["Sober Date", "Start Date"]);
    await interact(() => radio("off")?.click());
    await interact(() => submit(form));
    expect(calls.find((call) => call.method === "PUT")?.body).toEqual({
      celebrations: "off", fieldId: startDate, expected: { celebrations: "on", fieldId: startDate },
    });
  });

  it("asks for a date before turning On, without sending anything", async () => {
    const calls = mockApi({ ["GET " + noticesPath]: notices, ["GET " + celebrationsPath]: noCelebrations });
    await visit("/c/sunday-table/admin/automatic-posts");
    await interact(() => radio("on")?.click());
    await interact(() => submit(form));
    expect(calls.some((call) => call.method === "PUT")).toBe(false);
    expect(alerts()).toContain("Choose a date to celebrate.");
    expect(select()?.getAttribute("aria-invalid")).toBe("true");
  });

  it("with no eligible date, says how to add one and keeps On unavailable", async () => {
    mockApi({ ["GET " + noticesPath]: notices, ["GET " + celebrationsPath]: { celebrations: "off", fieldId: null, fields: [] } });
    await visit("/c/sunday-table/admin/automatic-posts");
    expect(container.querySelector(form)?.textContent).toContain("Add a full date under Profile Fields to celebrate it.");
    expect(radio("on")?.disabled).toBe(true);
    expect(radio("off")?.disabled).toBe(false);
    expect(select()?.disabled).toBe(true);
  });

  it("keeps the draft with a reload offer when the settings changed first", async () => {
    mockApi({ ["GET " + noticesPath]: notices, ["GET " + celebrationsPath]: noCelebrations, ["PUT " + celebrationsPath]: conflict });
    await visit("/c/sunday-table/admin/automatic-posts");
    await interact(() => radio("on")?.click());
    await interact(() => choose(select(), startDate));
    await interact(() => submit(form));
    expect(alerts().join()).toContain("These settings changed while you were editing.");
    expect(select()?.value).toBe(startDate);
  });

  it("shows the server's date error inline", async () => {
    mockApi({
      ["GET " + noticesPath]: notices, ["GET " + celebrationsPath]: noCelebrations,
      ["PUT " + celebrationsPath]: () => Response.json({ code: "INVALID_INPUT", fieldErrors: { fieldId: ["Choose which date to celebrate."] } }, { status: 400 }),
    });
    await visit("/c/sunday-table/admin/automatic-posts");
    await interact(() => radio("on")?.click());
    await interact(() => choose(select(), startDate));
    await interact(() => submit(form));
    expect(alerts()).toContain("Choose which date to celebrate.");
  });
});

describe("planning a Meetup in the community's zone", () => {
  it("starts a new Meetup in the community zone, not the device zone", async () => {
    mockApi({});
    await visit("/c/sunday-table/meetups/new");
    expect(container.querySelector<HTMLInputElement>("[name=planningZone]")?.value).toBe("Pacific/Auckland");
  });

  it("starts a new time ballot in the community zone", async () => {
    mockApi({});
    await visit("/c/sunday-table/meetups/find-a-time");
    expect(container.querySelector<HTMLInputElement>("[name=planningZone]")?.value).toBe("Pacific/Auckland");
  });
});
