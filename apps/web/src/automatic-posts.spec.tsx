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
const noCelebrations = { fieldId: null, fields: [{ id: soberDate, name: "Sober Date" }, { id: startDate, name: "Start Date" }] };

type Call = { method: string; path: string; body: unknown };
type Reply = Response | object | (() => Response);

function mockApi(routes: Record<string, Reply>) {
  const calls: Call[] = [];
  const table = new Map<string, Reply>(Object.entries({ "GET /api/session": { id: "north", email: "north@example.test" }, "GET /api/communities/sunday-table": owner, ...routes }));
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
  const opener = () => container.querySelector<HTMLButtonElement>(form + " button[aria-haspopup=dialog]");
  const cityButtons = () => [...container.querySelectorAll<HTMLButtonElement>("dialog .sheet-rows button")];
  const cityName = (item: HTMLButtonElement) => item.querySelector(".time-zone-place > span")?.textContent;
  const open = () => interact(() => opener()?.click());
  async function chooseCity(city: string) {
    await open();
    const button = cityButtons().find((item) => cityName(item) === city);
    if (!button) throw new Error("Missing city " + city);
    await interact(() => button.click());
  }

  it("shows the saved city and saves a choice from the sheet with the expected zone and a toast", async () => {
    const calls = mockApi({ ["PATCH " + settings + "time-zone"]: { ...owner, timeZone: "Europe/Paris" } });
    await visit("/c/sunday-table/admin/community-details");
    expect(container.querySelector(form + " h2")?.textContent).toBe("Time Zone");
    expect(opener()?.textContent).toBe("Community time zone: Auckland");
    expect(container.querySelector(form + " .hint")?.textContent).toBe("Decides when a day starts for Chat’s scheduled posts, and is the starting zone for new Meetups.");
    expect(container.querySelector<HTMLButtonElement>(form + " button[type=submit]")?.disabled).toBe(true);

    await chooseCity("Paris");
    await interact(() => submit(form));
    expect(calls.find((call) => call.method === "PATCH")?.body).toEqual({ timeZone: "Europe/Paris", expectedTimeZone: "Pacific/Auckland" });
    expect(container.querySelector(".toast")?.textContent).toBe("Community time zone saved.");
  });

  it("includes the saved zone when the browser does not list it", async () => {
    mockApi({ "GET /api/communities/sunday-table": { ...owner, timeZone: "Etc/Unlisted" } });
    await visit("/c/sunday-table/admin/community-details");
    expect(opener()?.textContent).toBe("Community time zone: Unlisted");
    await open();
    expect(cityButtons().find((item) => cityName(item) === "Unlisted")?.getAttribute("aria-pressed")).toBe("true");
  });

  const cities = () => cityButtons().map(cityName);
  const browserZones = (zones: string[]) => vi.spyOn(Intl, "supportedValuesOf").mockReturnValue(zones);
  const parisSaved = { "GET /api/communities/sunday-table": { ...owner, timeZone: "Europe/Paris" } };
  const calcuttaSaved = { "GET /api/communities/sunday-table": { ...owner, timeZone: "Asia/Calcutta" } };

  it.each([
    ["old names only", ["Asia/Calcutta", "Europe/Kiev", "Europe/Paris"]],
    ["current names only", ["Asia/Kolkata", "Europe/Kyiv", "Europe/Paris"]],
    ["both spellings", ["Asia/Calcutta", "Asia/Kolkata", "Europe/Kiev", "Europe/Kyiv", "Europe/Paris"]],
  ])("lists each zone once under its current name when the browser lists %s", async (_name, zones) => {
    browserZones(zones);
    mockApi(parisSaved);
    await visit("/c/sunday-table/admin/community-details");
    await open();
    const shown = cities();
    expect(shown).toEqual(expect.arrayContaining(["Kolkata", "Kyiv", "Paris", "UTC"]));
    expect(shown).not.toContain("Calcutta");
    expect(shown).not.toContain("Kiev");
    expect(new Set(shown).size).toBe(shown.length);
  });

  it.each([["old", "Asia/Calcutta"], ["current", "Asia/Kolkata"]])("shows a zone stored under an old name as the current name when the browser lists the %s one", async (_name, listed) => {
    browserZones([listed, "Europe/Paris"]);
    mockApi(calcuttaSaved);
    await visit("/c/sunday-table/admin/community-details");
    expect(opener()?.textContent).toBe("Community time zone: Kolkata");
    expect(container.querySelector<HTMLButtonElement>(form + " button[type=submit]")?.disabled).toBe(true);
  });

  it.each(["Europe/Kiev", "Europe/Kyiv"])("keeps %s as the expected value when the browser knows only the older spelling", async (saved) => {
    const original = Intl.DateTimeFormat;
    browserZones(["Europe/Kiev", "Europe/Paris"]);
    vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function format(locale, options) {
      if (options?.timeZone === "Europe/Kyiv") throw new RangeError("Invalid time zone");
      return new original(locale, options);
    });
    const calls = mockApi({ "GET /api/communities/sunday-table": { ...owner, timeZone: saved }, ["PATCH " + settings + "time-zone"]: { ...owner, timeZone: "Europe/Paris" } });
    await visit("/c/sunday-table/admin/community-details");
    expect(opener()?.textContent).toBe("Community time zone: Kyiv");
    await chooseCity("Paris");
    await chooseCity("Kyiv");
    expect(container.querySelector<HTMLButtonElement>(form + " button[type=submit]")?.disabled).toBe(true);
    await chooseCity("Paris");
    await interact(() => submit(form));
    expect(calls.find((call) => call.method === "PATCH")?.body).toEqual({ timeZone: "Europe/Paris", expectedTimeZone: saved });
  });

  it("saves the current name against the stored spelling, and returning to the shown zone is no change", async () => {
    browserZones(["Asia/Calcutta", "Europe/Paris"]);
    const calls = mockApi({ ...calcuttaSaved, ["PATCH " + settings + "time-zone"]: { ...owner, timeZone: "Europe/Paris" } });
    await visit("/c/sunday-table/admin/community-details");
    await chooseCity("Paris");
    await chooseCity("Kolkata");
    expect(container.querySelector<HTMLButtonElement>(form + " button[type=submit]")?.disabled).toBe(true);
    await chooseCity("Paris");
    await interact(() => submit(form));
    expect(calls.find((call) => call.method === "PATCH")?.body).toEqual({ timeZone: "Europe/Paris", expectedTimeZone: "Asia/Calcutta" });
  });

  it("writes the current name when the browser lists only the old one", async () => {
    browserZones(["Asia/Calcutta"]);
    const calls = mockApi({ ...parisSaved, ["PATCH " + settings + "time-zone"]: { ...owner, timeZone: "Asia/Kolkata" } });
    await visit("/c/sunday-table/admin/community-details");
    await chooseCity("Kolkata");
    await interact(() => submit(form));
    expect(calls.find((call) => call.method === "PATCH")?.body).toEqual({ timeZone: "Asia/Kolkata", expectedTimeZone: "Europe/Paris" });
  });

  it("keeps the choice and offers a reload when the zone changed first", async () => {
    mockApi({ ["PATCH " + settings + "time-zone"]: () => Response.json({ code: "COMMUNITY_SETTINGS_CONFLICT" }, { status: 409 }) });
    await visit("/c/sunday-table/admin/community-details");
    await chooseCity("Tokyo");
    await interact(() => submit(form));
    expect(alerts().join()).toContain("These settings changed while you were editing.");
    expect(opener()?.textContent).toBe("Community time zone: Tokyo");
  });
});

describe("the Celebrations page", () => {
  const form = "form[aria-label='Milestone Celebrations']";
  const enabled = { ...owner, features: [...owner.features, "chat", "celebrations"] };
  const select = () => container.querySelector<HTMLSelectElement>(form + " select");
  const conflict = () => Response.json({ code: "COMMUNITY_SETTINGS_CONFLICT" }, { status: 409 });
  const withCelebrations = (routes: Record<string, Reply> = {}) => mockApi({ "GET /api/communities/sunday-table": enabled, ...routes });

  it("is listed in Admin with its description only while Celebrations is on", async () => {
    withCelebrations();
    await visit("/c/sunday-table/admin");
    const link = [...container.querySelectorAll("nav[aria-label='Admin sections'] a")].find((item) => item.getAttribute("href")?.endsWith("/admin/celebrations"));
    expect(link?.textContent).toContain("Celebrations");
    expect(link?.textContent).toContain("Choose which date Community Chat celebrates.");
    expect(container.querySelector("a[href$='/admin/automatic-posts']")).toBeNull();
  });

  it("is left out of the Admin list while Celebrations is off", async () => {
    mockApi({});
    await visit("/c/sunday-table/admin");
    expect(container.querySelector("nav[aria-label='Admin sections'] a[href$='/admin/celebrations']")).toBeNull();
  });

  it("holds the celebrated date alone, with its hints and no On or Off choice", async () => {
    withCelebrations({ ["GET " + celebrationsPath]: noCelebrations });
    await visit("/c/sunday-table/admin/celebrations");
    expect(container.querySelector("h1")?.textContent).toBe("Celebrations");
    expect([...container.querySelectorAll("main form")].map((item) => item.getAttribute("aria-label"))).toEqual(["Milestone Celebrations"]);
    expect(container.querySelector(form + " input[type=radio]")).toBeNull();
    expect(container.querySelector(form + " label[for]")?.textContent).toBe("Celebrated date");
    expect([...(select()?.options ?? [])].map((option) => option.textContent)).toEqual(["No date", "Sober Date", "Start Date"]);
    expect(select()?.value).toBe("");
    const hints = [...container.querySelectorAll(form + " .hint")].map((hint) => hint.textContent);
    expect(hints).toContain("Posts a celebration in Community Chat on a member’s milestones in this date: weeks one to four, each month, and each year. Only members who turn it on for themselves are celebrated.");
    const consequences = [...container.querySelectorAll(form + " > p:not(.hint)")].map((paragraph) => paragraph.textContent);
    expect(consequences).toContain("Changing the date clears members’ choices for the old one.");
    expect(container.querySelector(form + " button[type=submit]")).toBeNull();
  });

  it("saves the chosen date with the expected one and a toast", async () => {
    const saved = { ...noCelebrations, fieldId: soberDate };
    const calls = withCelebrations({ ["GET " + celebrationsPath]: noCelebrations, ["PUT " + celebrationsPath]: saved });
    await visit("/c/sunday-table/admin/celebrations");
    await interact(() => choose(select(), soberDate));
    await interact(() => submit(form));
    expect(calls.find((call) => call.method === "PUT")?.body).toEqual({ fieldId: soberDate, expected: { fieldId: null } });
    expect(container.querySelector(".toast")?.textContent).toBe("Milestone celebrations saved.");
  });

  it("starts from the saved date and can set it back to No date", async () => {
    const saved = { fieldId: startDate, fields: noCelebrations.fields };
    const calls = withCelebrations({ ["GET " + celebrationsPath]: saved, ["PUT " + celebrationsPath]: { ...saved, fieldId: null } });
    await visit("/c/sunday-table/admin/celebrations");
    expect(select()?.value).toBe(startDate);
    await interact(() => choose(select(), ""));
    await interact(() => submit(form));
    expect(calls.find((call) => call.method === "PUT")?.body).toEqual({ fieldId: null, expected: { fieldId: startDate } });
  });

  it("with no eligible date, says how to add one and keeps the select unavailable", async () => {
    withCelebrations({ ["GET " + celebrationsPath]: { fieldId: null, fields: [] } });
    await visit("/c/sunday-table/admin/celebrations");
    expect(container.querySelector(form)?.textContent).toContain("Add a full date under Profile Fields to celebrate it.");
    expect(select()?.disabled).toBe(true);
  });

  it("keeps the draft with a reload offer when the settings changed first", async () => {
    withCelebrations({ ["GET " + celebrationsPath]: noCelebrations, ["PUT " + celebrationsPath]: conflict });
    await visit("/c/sunday-table/admin/celebrations");
    await interact(() => choose(select(), startDate));
    await interact(() => submit(form));
    expect(alerts().join()).toContain("These settings changed while you were editing.");
    expect(select()?.value).toBe(startDate);
  });

  it("shows the server's date error inline", async () => {
    withCelebrations({
      ["GET " + celebrationsPath]: noCelebrations,
      ["PUT " + celebrationsPath]: () => Response.json({ code: "INVALID_INPUT", fieldErrors: { fieldId: ["Choose which date to celebrate."] } }, { status: 400 }),
    });
    await visit("/c/sunday-table/admin/celebrations");
    await interact(() => choose(select(), startDate));
    await interact(() => submit(form));
    expect(alerts()).toContain("Choose which date to celebrate.");
  });

  it("is not found while Celebrations is off, and asks for nothing", async () => {
    const calls = mockApi({ ["GET " + celebrationsPath]: noCelebrations });
    await visit("/c/sunday-table/admin/celebrations");
    expect(container.querySelector("h1")?.textContent).toBe("This page is unavailable.");
    expect(container.querySelector(form)).toBeNull();
    expect(calls.some((call) => call.path.includes("/profile-dates/celebrations"))).toBe(false);
  });

  it("is not available to a member who is not an owner", async () => {
    mockApi({ "GET /api/communities/sunday-table": { ...enabled, membership: { displayName: "North", role: "member" } }, ["GET " + celebrationsPath]: noCelebrations });
    await visit("/c/sunday-table/admin/celebrations");
    expect(container.querySelector(form)).toBeNull();
  });
});

describe("planning a Meetup in the community's zone", () => {
  it("starts a new Meetup in the community zone, not the device zone", async () => {
    mockApi({});
    await visit("/c/sunday-table/meetups/new");
    expect(container.textContent).toContain("Time zone Auckland, the community’s zone");
  });

  it("starts a new time ballot in the community zone", async () => {
    mockApi({});
    await visit("/c/sunday-table/meetups/find-a-time");
    expect(container.querySelector<HTMLInputElement>("[name=planningZone]")?.value).toBe("Pacific/Auckland");
  });
});
