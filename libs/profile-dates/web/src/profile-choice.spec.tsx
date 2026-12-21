import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Community } from "@folkstead/contracts/community";
import type { SelfProfileDates } from "#profile-dates/contracts";
import { NoticeContext } from "#platform/web";
import { ProfileDateEditor } from "./profile-date-editor";

const community: Community = {
  id: "10000000-0000-4000-8000-000000000001", slug: "grove", name: "The Grove",
  purpose: "A place to gather", guidelines: "Be kind", theme: "grove", timeZone: "UTC", hasLogo: false, features: ["members-directory"],
  membership: { displayName: "Rae", role: "member" },
};
const fieldId = "10000000-0000-4000-8000-000000000010";
const host = { id: "10000000-0000-4000-8000-000000000011", label: "Can host" };
const drive = { id: "10000000-0000-4000-8000-000000000012", label: "Can drive" };
const setup = { id: "10000000-0000-4000-8000-000000000013", label: "Can set up" };
const options = [host, drive, setup];

type ChoiceEntry = Extract<SelfProfileDates["fields"][number], { type: "choice" }>;
const choiceField = (extra: Partial<ChoiceEntry> = {}): ChoiceEntry => ({
  id: fieldId, type: "choice", name: "Volunteer interests", helpText: "Tick what you like.", required: false, sharing: "community-visible", selection: "multiple",
  options, selectedOptionIds: [], shared: false, version: 0, ...extra,
});
const profile = (field: ChoiceEntry, revision = 1): SelfProfileDates => ({
  revision, membershipId: "10000000-0000-4000-8000-000000000002", displayName: "Rae", photoVersion: null, fields: [field],
  layout: { sections: [{ id: "10000000-0000-4000-8000-000000000009", name: "Dates", icon: null, fieldIds: [fieldId], subsections: [] }] }, inactiveEntries: [], celebration: null,
});

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let notices: string[];

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  notices = [];
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function render(initial: SelfProfileDates) {
  act(() => root.render(<NoticeContext.Provider value={(message) => notices.push(message)}>
    <ProfileDateEditor community={community} initial={initial} /></NoticeContext.Provider>));
}

/** Serves `current` for reads and records writes, then lets the test decide what the next read returns. */
function serve(current: () => SelfProfileDates, status = 204, code?: string) {
  const writes: { method: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>((_path, init) => {
    if (init?.method === "PUT" || init?.method === "DELETE") {
      writes.push({ method: init.method, body: JSON.parse(typeof init.body === "string" ? init.body : "{}") });
      return Promise.resolve(status === 204 ? new Response(null, { status }) : Response.json({ code }, { status }));
    }
    return Promise.resolve(Response.json(current()));
  }));
  return writes;
}

const checkbox = (label: string) => {
  const found = Array.from(container.querySelectorAll("input[type=checkbox]")).find((item) => item.closest("label")?.textContent?.startsWith(label));
  if (!(found instanceof HTMLInputElement)) throw new Error("Missing checkbox " + label);
  return found;
};
function confirmation(value = "community") {
  const radio = container.querySelector<HTMLInputElement>(`input[value="${value}"]`);
  if (!radio) throw new Error("Missing audience");
  return radio;
}
const button = (label: string) => {
  if (label.startsWith("Save ")) {
    const submit = container.querySelector<HTMLButtonElement>(`form[aria-label="${label.slice(5)}"] button[type=submit]`);
    if (!submit) throw new Error("Missing save for " + label);
    return submit;
  }
  const found = Array.from(container.querySelectorAll("button")).find((item) => item.textContent === label);
  if (!found) throw new Error("Missing button " + label);
  return found;
};
const toggle = (input: HTMLInputElement) => act(() => input.click());
const press = (label: string) => act(() => { button(label).click(); return Promise.resolve(); });
const form = () => {
  const found = container.querySelector('form[aria-label="Volunteer interests"]');
  if (!found) throw new Error("Missing form");
  return found;
};

it("labels the audience before the options and saves unconfirmed choices as a draft", async () => {
  let stored = profile(choiceField());
  const writes = serve(() => stored);
  render(stored);
  const fieldset = form().querySelector("fieldset");
  expect(fieldset?.querySelector("legend")?.textContent).toBe("Volunteer interests");
  const audience = document.getElementById(fieldset?.getAttribute("aria-describedby") ?? "");
  expect(audience?.textContent).toContain("Only me by default");
  expect(audience?.compareDocumentPosition(checkbox("Can host"))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(form().textContent).toContain("Tick what you like.");
  expect(Array.from(form().querySelectorAll("label"), (item) => item.textContent).slice(0, 3)).toEqual(["Can host", "Can drive", "Can set up"]);
  expect(confirmation().disabled).toBe(true);
  expect(button("Save Volunteer interests").disabled).toBe(true);
  expect(form().textContent).not.toContain("Clear");

  toggle(checkbox("Can set up"));
  toggle(checkbox("Can host"));
  expect(confirmation().disabled).toBe(false);
  expect(confirmation().checked).toBe(false);
  expect(form().textContent).toContain("Unsaved → Only me");
  expect(button("Save Volunteer interests").disabled).toBe(false);

  stored = profile(choiceField({ selectedOptionIds: [host.id, setup.id], version: 1 }), 1);
  await press("Save Volunteer interests");
  expect(writes).toEqual([{ method: "PUT", body: { expectedRevision: 1, expectedVersion: 0, optionIds: [host.id, setup.id], shared: false } }]);
  expect(notices).toEqual(["Volunteer interests saved as a draft."]);
  expect(form().textContent).toContain("Saved · Only me");
  expect(button("Clear")).toBeTruthy();
});

it("reopens a draft unconfirmed and publishes only after the member confirms", async () => {
  let stored = profile(choiceField({ selectedOptionIds: [host.id, drive.id], version: 1 }));
  const writes = serve(() => stored);
  render(stored);
  expect(checkbox("Can host").checked).toBe(true);
  expect(checkbox("Can drive").checked).toBe(true);
  expect(confirmation().checked).toBe(false);
  expect(button("Save Volunteer interests").disabled).toBe(true);

  toggle(confirmation());
  expect(form().textContent).toContain("Unsaved → Community members");
  expect(button("Save Volunteer interests").disabled).toBe(false);
  stored = profile(choiceField({ selectedOptionIds: [host.id, drive.id], shared: true, version: 2 }));
  await press("Save Volunteer interests");
  expect(writes).toEqual([{ method: "PUT", body: { expectedRevision: 1, expectedVersion: 1, optionIds: [host.id, drive.id], shared: true } }]);
  expect(notices).toEqual(["Volunteer interests saved and shown on your profile."]);
  expect(form().textContent).toContain("Saved · Community members");
  expect(confirmation().checked).toBe(true);

  toggle(confirmation("only-me"));
  stored = profile(choiceField({ selectedOptionIds: [host.id, drive.id], shared: false, version: 3 }));
  await press("Save Volunteer interests");
  expect(writes[1]).toEqual({ method: "PUT", body: { expectedRevision: 1, expectedVersion: 2, optionIds: [host.id, drive.id], shared: false } });
  expect(notices.at(-1)).toBe("Volunteer interests saved as a draft.");
  stored = profile(choiceField(), 1);
  await press("Clear");
  await press("Clear value");
  expect(writes[2]).toEqual({ method: "DELETE", body: { expectedRevision: 1, expectedVersion: 3 } });
  expect(notices.at(-1)).toBe("Volunteer interests cleared.");
});

it("resets confirmation when the choices change", () => {
  render(profile(choiceField({ selectedOptionIds: [host.id], shared: true, version: 2 })));
  expect(confirmation().checked).toBe(true);
  expect(form().textContent).toContain("Saved · Community members");
  toggle(checkbox("Can drive"));
  expect(confirmation().checked).toBe(false);
  expect(form().textContent).toContain("Choose an audience again to share the edit.");
  toggle(checkbox("Can drive"));
  expect(confirmation().checked).toBe(false);
  toggle(checkbox("Can host"));
  expect(checkbox("Can host").checked).toBe(false);
  expect(confirmation().disabled).toBe(true);
  expect(button("Save Volunteer interests").disabled).toBe(true);
});

it("keeps the draft after a conflict and asks for confirmation again", async () => {
  const latest = profile(choiceField({ selectedOptionIds: [drive.id], shared: true, version: 5 }), 2);
  let stored = profile(choiceField({ selectedOptionIds: [host.id], shared: true, version: 4 }));
  const writes = serve(() => stored, 409, "PROFILE_DATE_ENTRY_STALE");
  render(stored);
  toggle(checkbox("Can set up"));
  toggle(confirmation());
  stored = latest;
  await press("Save Volunteer interests");
  expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/Refresh/);
  expect(button("Save Volunteer interests").disabled).toBe(true);
  expect(checkbox("Can set up").checked).toBe(true);
  await press("Refresh");
  expect(form().textContent).toContain("Saved valueCan drive");
  expect(checkbox("Can set up").checked).toBe(true);
  act(() => button("Use latest version with my draft").click());
  expect(checkbox("Can host").checked).toBe(true);
  expect(checkbox("Can set up").checked).toBe(true);
  expect(confirmation().checked).toBe(false);
  vi.stubGlobal("fetch", vi.fn<typeof fetch>((_path, init) => Promise.resolve(init?.method === "PUT"
    ? new Response(null, { status: 204 }) : Response.json(latest))));
  await press("Save Volunteer interests");
  expect(writes).toHaveLength(1);
});

it("lists saved choices from an archived field and deletes them", async () => {
  const inactive: SelfProfileDates = {
    revision: 2, membershipId: "10000000-0000-4000-8000-000000000002", displayName: "Rae", photoVersion: null, fields: [],
    layout: { sections: [] },
    inactiveEntries: [{ id: fieldId, name: "Volunteer interests", helpText: "", type: "choice", choices: ["Can host", "Can set up"], version: 3 }], celebration: null,
  };
  let stored = inactive;
  const writes = serve(() => stored);
  render(inactive);
  expect(container.textContent).toContain("Manage Saved Details");
  expect(container.textContent).toContain("Only you can see these. Their fields are no longer active.");
  expect(container.querySelector(".inactive-date")?.textContent).toContain("Can host, Can set up");
  stored = { ...inactive, inactiveEntries: [] };
  await press("Delete Volunteer interests");
  expect(writes).toEqual([{ method: "DELETE", body: { expectedRevision: 2, expectedVersion: 3 } }]);
  expect(container.textContent).not.toContain("Manage Saved Details");
});

it("renders a single-select Choice as radio buttons that replace the pick and send exactly one option", async () => {
  let stored = profile(choiceField({ name: "Preferred contact", selection: "single", selectedOptionIds: [] }));
  const writes = serve(() => stored);
  render(stored);
  const form = () => {
    const found = container.querySelector('form[aria-label="Preferred contact"]');
    if (!found) throw new Error("Missing form");
    return found;
  };
  const radios = () => Array.from(form().querySelectorAll<HTMLInputElement>(".choice-list input[type=radio]"));
  expect(form().querySelectorAll("input[type=checkbox]")).toHaveLength(0);
  expect(radios().map((radio) => radio.closest("label")?.textContent)).toEqual(["Can host", "Can drive", "Can set up"]);
  expect(new Set(radios().map((radio) => radio.name)).size).toBe(1);
  expect(radios()[0]?.name).not.toBe("");
  expect(form().textContent).toContain("Only me by default");
  expect(form().textContent).toContain("Who can see this after saving?");
  act(() => radios()[0]?.click());
  act(() => radios()[2]?.click());
  expect(radios().map((radio) => radio.checked)).toEqual([false, false, true]);
  const confirm = confirmation();
  if (!confirm) throw new Error("Missing confirmation");
  act(() => confirm.click());
  expect(form().textContent).toContain("Unsaved → Community members");
  stored = profile(choiceField({ name: "Preferred contact", selection: "single", selectedOptionIds: [setup.id], shared: true, version: 1 }));
  await press("Save Preferred contact");
  expect(writes).toEqual([{ method: "PUT", body: { expectedRevision: 1, expectedVersion: 0, optionIds: [setup.id], shared: true } }]);
  expect(notices).toEqual(["Preferred contact saved and shown on your profile."]);
});

it.each([true, false])("confirms a lost choice save only with the intended audience (match %s)", async (shared) => {
  const writes = serve(() => profile(choiceField({ selectedOptionIds: [drive.id, host.id], version: 1, shared })), 503);
  render(profile(choiceField()));
  toggle(checkbox("Can host"));
  toggle(checkbox("Can drive"));
  toggle(confirmation());
  await press("Save Volunteer interests");
  await press("Refresh");
  expect(writes).toHaveLength(1);
  expect(notices).toEqual(shared ? ["Volunteer interests saved and shown on your profile."] : []);
  expect(form().textContent?.includes("Use latest version")).toBe(!shared);
});
