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
const textId = "10000000-0000-4000-8000-000000000010";
const linkId = "10000000-0000-4000-8000-000000000011";
const bioId = "10000000-0000-4000-8000-000000000012";

type Entry = SelfProfileDates["fields"][number];
type TextEntry = Extract<Entry, { type: "text" }>;
type LinkEntry = Extract<Entry, { type: "link" }>;
const textField = (extra: Partial<TextEntry> = {}): TextEntry => ({
  id: textId, type: "text", format: "short", name: "Home town", helpText: "Where you grew up.", required: false, sharing: "community-visible",
  value: null, shared: false, version: 0, ...extra,
});
const bioField = (extra: Partial<TextEntry> = {}): TextEntry => textField({ id: bioId, format: "multiline", name: "About me", helpText: "", ...extra });
const linkField = (extra: Partial<LinkEntry> = {}): LinkEntry => ({
  id: linkId, type: "link", name: "Website", helpText: "", required: false, sharing: "community-visible", value: null, shared: false, version: 0, ...extra,
});
const profile = (fields: Entry[], revision = 1, inactiveEntries: SelfProfileDates["inactiveEntries"] = []): SelfProfileDates => ({
  revision, membershipId: "10000000-0000-4000-8000-000000000002", displayName: "Rae", photoVersion: null, fields,
  layout: { sections: [{ id: "10000000-0000-4000-8000-000000000009", name: "About", icon: null, fieldIds: fields.map(({ id }) => id), subsections: [] }] },
  inactiveEntries, celebration: null,
});

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let notices: string[];

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute("open"); };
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

const form = (name: string) => {
  const found = container.querySelector<HTMLFormElement>(`form[aria-label="${name}"]`);
  if (!found) throw new Error("Missing form " + name);
  return found;
};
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
const textbox = (name: string) => {
  const found = form(name).querySelector("input:not([type=checkbox]), textarea");
  if (!(found instanceof HTMLInputElement || found instanceof HTMLTextAreaElement)) throw new Error("Missing textbox " + name);
  return found;
};
const confirmation = (name: string) => {
  const found = form(name).querySelector('input[value="community"]');
  if (!(found instanceof HTMLInputElement)) throw new Error("Missing confirmation " + name);
  return found;
};
const type = (field: HTMLInputElement | HTMLTextAreaElement, value: string) => act(() => {
  const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
});
const press = (label: string) => act(() => { button(label).click(); return Promise.resolve(); });
const describedBy = (field: HTMLElement) => (field.getAttribute("aria-describedby") ?? "").split(" ")
  .map((id) => document.getElementById(id)?.textContent ?? "");

it("reviews a competing display name and uses the server's name after Refresh", async () => {
  let stored = profile([]);
  render(stored);
  const writes: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>((_path, init) => {
    if (init?.method !== "PUT") return Promise.resolve(Response.json(stored));
    const body: unknown = JSON.parse(typeof init.body === "string" ? init.body : "{}");
    writes.push(body);
    return Promise.resolve(Response.json({ code: "DISPLAY_NAME_CHANGED" }, { status: 409 }));
  }));
  const nameRow = container.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]');
  if (!nameRow) throw new Error("Missing display name editor");
  const save = () => {
    const submit = container.querySelector<HTMLButtonElement>('dialog button[type="submit"]');
    if (!submit) throw new Error("Missing display name save");
    return act(() => { submit.click(); return Promise.resolve(); });
  };
  act(() => nameRow.click());
  const input = container.querySelector<HTMLInputElement>("dialog input");
  if (!input) throw new Error("Missing display name input");
  type(input, "My edit");
  stored = { ...stored, displayName: "Elsewhere" };
  await save();
  expect(container.textContent).toContain("Your saved display name changed to Elsewhere.");
  expect(input.disabled).toBe(true);
  await press("Keep my edit");
  expect(input.value).toBe("My edit");
  stored = { ...stored, displayName: "Newer name" };
  await save();
  expect(writes).toEqual([
    { displayName: "My edit", expectedDisplayName: "Rae" },
    { displayName: "My edit", expectedDisplayName: "Elsewhere" },
  ]);
  await press("Cancel");
  expect(nameRow.textContent).toContain("Newer name");

  stored = { ...stored, displayName: "Rae" };
  await press("Refresh");
  expect(nameRow.textContent).toContain("Rae");
  expect(nameRow.textContent).not.toContain("Newer name");
});

it("labels a short Text field's audience before the input, limits it to 100 characters, and counts them", async () => {
  let stored = profile([textField()]);
  const writes = serve(() => stored);
  render(stored);
  const input = textbox("Home town");
  expect(input).toBeInstanceOf(HTMLInputElement);
  expect(input.maxLength).toBe(100);
  expect(form("Home town").querySelector("label")?.textContent).toBe("Home town");
  expect(form("Home town").textContent).toContain("Where you grew up.");
  const audience = form("Home town").querySelector(".profile-audience");
  expect(audience?.textContent).toBe("Only me by default");
  expect(audience?.compareDocumentPosition(input)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(describedBy(input)).toContain("0 / 100");
  expect(confirmation("Home town").disabled).toBe(true);
  expect(button("Save Home town").disabled).toBe(true);
  expect(container.textContent).not.toContain("Clear");

  type(input, "  Springfield ");
  expect(describedBy(input)).toContain("11 / 100");
  expect(confirmation("Home town").disabled).toBe(false);
  expect(confirmation("Home town").checked).toBe(false);
  expect(form("Home town").textContent).toContain("Unsaved → Only me");
  stored = profile([textField({ value: "Springfield", version: 1 })]);
  await press("Save Home town");
  expect(writes).toEqual([{ method: "PUT", body: { expectedRevision: 1, expectedVersion: 0, value: "Springfield", shared: false } }]);
  expect(notices).toEqual(["Home town saved as a draft."]);
  expect(form("Home town").textContent).toContain("Saved · Only me");
  expect(button("Clear")).toBeTruthy();
});

it("uses a textarea for multiline text with a 1,000 character limit and keeps its line breaks", async () => {
  let stored = profile([bioField()]);
  const writes = serve(() => stored);
  render(stored);
  const area = textbox("About me");
  expect(area).toBeInstanceOf(HTMLTextAreaElement);
  expect(area.maxLength).toBe(1000);
  expect(describedBy(area)).toContain("0 / 1,000");
  type(area, "One\r\nTwo\n\nThree");
  act(() => confirmation("About me").click());
  expect(form("About me").textContent).toContain("Unsaved → Community members");
  stored = profile([bioField({ value: "One\nTwo\n\nThree", shared: true, version: 1 })]);
  await press("Save About me");
  expect(writes).toEqual([{ method: "PUT", body: { expectedRevision: 1, expectedVersion: 0, value: "One\nTwo\n\nThree", shared: true } }]);
  expect(notices).toEqual(["About me saved and shown on your profile."]);
  expect(form("About me").textContent).toContain("Saved · Community members");
  expect(textbox("About me").value).toBe("One\nTwo\n\nThree");
});

it("clears the confirmation when the text changes and compares normalized values for changes", () => {
  render(profile([textField({ value: "Springfield", shared: true, version: 2 })]));
  const input = textbox("Home town");
  expect(confirmation("Home town").checked).toBe(true);
  expect(form("Home town").textContent).toContain("Saved · Community members");
  type(input, " Springfield\n");
  expect(confirmation("Home town").checked).toBe(true);
  expect(button("Save Home town").disabled).toBe(true);
  type(input, "Shelbyville");
  expect(confirmation("Home town").checked).toBe(false);
  expect(form("Home town").textContent).toContain("Choose an audience again to share the edit.");
  expect(button("Save Home town").disabled).toBe(false);
  act(() => confirmation("Home town").click());
  type(input, "Shelbyville ");
  expect(confirmation("Home town").checked).toBe(true);
  type(input, "   ");
  expect(confirmation("Home town").disabled).toBe(true);
  expect(button("Save Home town").disabled).toBe(true);
});

it("clears a saved text value and reports it", async () => {
  let stored = profile([textField({ value: "Springfield", shared: true, version: 2 })]);
  const writes = serve(() => stored);
  render(stored);
  stored = profile([textField({ version: 3 })]);
  await press("Clear");
  expect(writes).toHaveLength(0);
  await press("Clear value");
  expect(writes).toEqual([{ method: "DELETE", body: { expectedRevision: 1, expectedVersion: 2 } }]);
  expect(notices).toEqual(["Home town cleared."]);
  expect(textbox("Home town").value).toBe("");
});

it("shows the server's text error inline and keeps the draft", async () => {
  const stored = profile([textField()]);
  vi.stubGlobal("fetch", vi.fn<typeof fetch>((_path, init) => Promise.resolve(init?.method === "PUT"
    ? Response.json({ code: "INVALID_INPUT", fieldErrors: { value: ["Use 100 characters or fewer."] } }, { status: 400 })
    : Response.json(stored))));
  render(stored);
  type(textbox("Home town"), "Springfield");
  await press("Save Home town");
  const alert = form("Home town").querySelector('[role="alert"]');
  expect(alert?.textContent).toBe("Use 100 characters or fewer.");
  expect(describedBy(textbox("Home town"))).toContain("Use 100 characters or fewer.");
  expect(textbox("Home town").value).toBe("Springfield");
  expect(textbox("Home town").getAttribute("aria-invalid")).toBe("true");
});

it("keeps a text draft after a conflict and offers the latest version", async () => {
  const latest = profile([textField({ value: "Capital City", shared: true, version: 5 })], 2);
  let stored = profile([textField({ value: "Springfield", shared: true, version: 4 })]);
  const writes = serve(() => stored, 409, "PROFILE_DATE_ENTRY_STALE");
  render(stored);
  type(textbox("Home town"), "Shelbyville");
  act(() => confirmation("Home town").click());
  stored = latest;
  await press("Save Home town");
  expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/Refresh/);
  expect(button("Save Home town").disabled).toBe(true);
  await press("Refresh");
  expect(form("Home town").textContent).toContain("Saved valueCapital City");
  expect(textbox("Home town").value).toBe("Shelbyville");
  act(() => button("Use latest version with my draft").click());
  expect(textbox("Home town").value).toBe("Shelbyville");
  expect(confirmation("Home town").checked).toBe(false);
  vi.stubGlobal("fetch", vi.fn<typeof fetch>((_path, init) => Promise.resolve(init?.method === "PUT"
    ? new Response(null, { status: 204 }) : Response.json(latest))));
  await press("Save Home town");
  expect(writes).toHaveLength(1);
});

it("accepts a link without a scheme and sends its normalized https form", async () => {
  let stored = profile([linkField()]);
  const writes = serve(() => stored);
  render(stored);
  const input = textbox("Website");
  expect(input).toBeInstanceOf(HTMLInputElement);
  expect(input.type).toBe("url");
  expect(input.inputMode).toBe("url");
  expect(input.autocomplete).toBe("url");
  expect(input.maxLength).toBe(2000);
  expect(form("Website").noValidate).toBe(true);
  expect(form("Website").textContent).toContain("Only me by default");
  type(input, " Example.com/me ");
  act(() => confirmation("Website").click());
  expect(form("Website").textContent).toContain("Unsaved → Community members");
  stored = profile([linkField({ value: "https://example.com/me", shared: true, version: 1 })]);
  await press("Save Website");
  expect(writes).toEqual([{ method: "PUT", body: { expectedRevision: 1, expectedVersion: 0, value: "https://example.com/me", shared: true } }]);
  expect(notices).toEqual(["Website saved and shown on your profile."]);
  expect(textbox("Website").value).toBe("https://example.com/me");
  expect(form("Website").textContent).toContain("Saved · Community members");
});

it("rejects other link schemes inline without sending a request", async () => {
  const writes = serve(() => profile([linkField()]));
  render(profile([linkField()]));
  const input = textbox("Website");
  type(input, "http://x.y");
  await press("Save Website");
  expect(form("Website").querySelector('[role="alert"]')?.textContent).toBe("Use a link that starts with https://.");
  expect(input.getAttribute("aria-invalid")).toBe("true");
  type(input, "javascript:alert(1)");
  expect(form("Website").querySelector('[role="alert"]')).toBeNull();
  await press("Save Website");
  expect(form("Website").querySelector('[role="alert"]')?.textContent).toBe("Use a link that starts with https://.");
  type(input, "localhost");
  await press("Save Website");
  expect(form("Website").querySelector('[role="alert"]')?.textContent).toBe("Enter a valid link.");
  expect(writes).toEqual([]);
});

it("clears the link confirmation when the link changes", () => {
  render(profile([linkField({ value: "https://example.com/", shared: true, version: 1 })]));
  expect(confirmation("Website").checked).toBe(true);
  type(textbox("Website"), "example.com");
  expect(confirmation("Website").checked).toBe(true);
  expect(button("Save Website").disabled).toBe(true);
  type(textbox("Website"), "example.org");
  expect(confirmation("Website").checked).toBe(false);
  expect(form("Website").textContent).toContain("Choose an audience again to share the edit.");
});

it("explains sharing once for a group of text and link fields", () => {
  render(profile([textField(), linkField()]));
  expect(container.textContent?.match(/Save a private draft or share with active members/g)).toHaveLength(1);
});

it("lists saved text and link values from archived fields and deletes them", async () => {
  const inactive = profile([], 2, [
    { id: bioId, name: "About me", helpText: "", type: "text", format: "multiline", value: "One\nTwo", version: 3 },
    { id: linkId, name: "Website", helpText: "", type: "link", value: "https://www.example.com/me", version: 4 },
  ]);
  let stored = inactive;
  const writes = serve(() => stored);
  render(inactive);
  const rows = Array.from(container.querySelectorAll(".inactive-date"));
  const text = rows[0]?.querySelector(".profile-text");
  expect(text?.textContent).toBe("One\nTwo");
  expect(rows[1]?.textContent).toContain("example.com");
  expect(rows[1]?.textContent).toContain("https://www.example.com/me");
  stored = { ...inactive, inactiveEntries: [] };
  await press("Delete Website");
  expect(writes).toEqual([{ method: "DELETE", body: { expectedRevision: 2, expectedVersion: 4 } }]);
});

it("saves one field without publishing another, then discards only the local edit", async () => {
  const town = textField({ value: "Willow", version: 1, shared: true });
  const initial = profile([town, bioField()]);
  const writes = serve(() => profile([town, bioField({ value: "Hello", version: 1 })]));
  render(initial);
  for (const row of container.querySelectorAll<HTMLButtonElement>(".profile-toggle")) act(() => row.click());
  type(textbox("Home town"), "Birch");
  type(textbox("About me"), "Hello");
  await press("Save About me");
  expect(writes).toEqual([{ method: "PUT", body: { expectedRevision: 1, expectedVersion: 0, value: "Hello", shared: false } }]);
  expect(textbox("Home town").value).toBe("Birch");
  expect(form("Home town").textContent).toContain("Saved · Community members");
  expect(form("Home town").textContent).toContain("Unsaved → Only me");
  await press("Discard");
  expect(textbox("Home town").value).toBe("Willow");
  expect(textbox("About me").value).toBe("Hello");
  expect(writes).toHaveLength(1);
});

it("requires a read after an uncertain result but permits retry after definite rejection", async () => {
  const initial = profile([textField()]);
  render(initial);
  type(textbox("Home town"), "Willow");
  const writes = serve(() => initial, 503);
  await press("Save Home town");
  expect(form("Home town").textContent).toContain("couldn’t confirm");
  expect(button("Save Home town").disabled).toBe(true);
  await press("Refresh");
  expect(writes).toHaveLength(1);
  expect(textbox("Home town").value).toBe("Willow");
  serve(() => initial, 422);
  await press("Save Home town");
  expect(form("Home town").textContent).toContain("Nothing was saved");
  expect(button("Save Home town").disabled).toBe(false);
  expect(textbox("Home town").value).toBe("Willow");
});

it("resets edits and open rows when the membership changes within the same community", () => {
  const initial = profile([textField()]);
  render(initial);
  act(() => container.querySelector<HTMLButtonElement>(".profile-toggle")?.click());
  type(textbox("Home town"), "Private draft");
  render({ ...initial, membershipId: "10000000-0000-4000-8000-000000000099" });
  expect(textbox("Home town").value).toBe("");
  expect(container.querySelector(".profile-toggle")?.getAttribute("aria-expanded")).toBe("false");
});

it("confirms a shared save after a lost response without clearing other drafts or replaying it", async () => {
  const initial = profile([textField(), bioField(), linkField()]);
  const stored = profile([textField({ value: "Willow", shared: true, version: 1 }), bioField(), linkField()]);
  const writes = serve(() => stored, 503);
  render(initial);
  act(() => form("Home town").querySelector<HTMLButtonElement>(".profile-toggle")?.click());
  type(textbox("Home town"), " Willow ");
  act(() => confirmation("Home town").click());
  type(textbox("About me"), "Still editing");
  await press("Save Home town");
  expect(form("Website").textContent).not.toContain("Review needed");
  expect(textbox("About me").disabled).toBe(false);
  expect(button("Save About me").disabled).toBe(true);
  type(textbox("About me"), "Newer draft");
  await press("Refresh");
  expect(writes).toHaveLength(1);
  expect(notices).toEqual(["Home town saved and shown on your profile."]);
  expect(form("Home town").textContent).not.toContain("Use latest");
  expect(form("Home town").querySelector(".profile-toggle")?.getAttribute("aria-expanded")).toBe("false");
  expect(textbox("About me").value).toBe("Newer draft");
  expect(button("Save About me").disabled).toBe(false);
});

it("recognizes an unconfirmed Clear only after a fresh read and preserves a newer edit", async () => {
  const town = textField({ value: "Willow", version: 1 });
  const writes = serve(() => profile([textField({ version: 2 })]), 503);
  render(profile([town]));
  type(textbox("Home town"), "Edits to clear");
  await press("Clear");
  await press("Clear value");
  await press("Refresh");
  expect(notices).toEqual(["Home town cleared."]);
  expect(textbox("Home town").value).toBe("");
  expect(writes).toHaveLength(1);

  type(textbox("Home town"), "Birch");
  serve(() => profile([textField({ value: "Birch", version: 3 })]), 503);
  await press("Save Home town");
  type(textbox("Home town"), "Hazel");
  await press("Refresh");
  expect(textbox("Home town").value).toBe("Hazel");
  expect(form("Home town").textContent).not.toContain("another device");
  expect(button("Save Home town").disabled).toBe(true);
});

it("keeps a failed page refresh visible after saving and allows discard before retry", async () => {
  const stored = profile([textField({ value: "Willow", version: 1 }), bioField()]);
  serve(() => stored);
  render(profile([textField(), bioField()]));
  type(textbox("Home town"), "Willow");
  await press("Save Home town");
  type(textbox("About me"), "Draft");
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(() => Promise.resolve(new Response(null, { status: 503 }))));
  await press("Refresh");
  expect(container.querySelector(".stack > [role=alert]")?.textContent).toContain("couldn’t refresh");
  expect(form("Home town").textContent).not.toContain("Review needed");
  expect(button("Save About me").disabled).toBe(true);
  await press("Discard");
  expect(textbox("About me").value).toBe("");
  serve(() => stored);
  await press("Refresh");
  expect(container.querySelector("[role=alert]")).toBeNull();
});
