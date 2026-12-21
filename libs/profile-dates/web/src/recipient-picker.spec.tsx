import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Community } from "@folkstead/contracts/community";
import type { SelfProfileDates } from "#profile-dates/contracts";
import { ProfileDateEditor } from "./profile-date-editor";

const community: Community = {
  id: "10000000-0000-4000-8000-000000000001", slug: "grove", name: "The Grove",
  purpose: "A place to gather", guidelines: "Be kind", theme: "grove", timeZone: "UTC", hasLogo: false, features: ["members-directory"],
  membership: { displayName: "Rae", role: "member" },
};
const viewerId = "10000000-0000-4000-8000-000000000002";
const fieldId = "10000000-0000-4000-8000-000000000003";
const id = (n: number) => "20000000-0000-4000-8000-" + String(n).padStart(12, "0");
const names = ["Ana", "Ben", "Cy", "Dee", "Eli", "Fay", "Gus", "Hal", "Ivy", "Jo", "Jo", "Kit"];
const directory = {
  viewerMembershipId: viewerId,
  members: [{ membershipId: viewerId, displayName: "Rae", photoVersion: null, owner: false, badges: [] },
    ...names.map((displayName, index) => ({ membershipId: id(index + 1), displayName, photoVersion: null, owner: false, badges: [] }))],
};
const emptyField: Extract<SelfProfileDates["fields"][number], { type: "date" }> = {
  id: fieldId, name: "Birthday", helpText: "", required: false, type: "date", format: "month-day", value: null, version: 0, shared: false,
  sharing: "selected-or-community", recipients: [],
};
const savedField: Extract<SelfProfileDates["fields"][number], { type: "date" }> = {
  ...emptyField, value: "01-02", version: 1, recipients: [
    { membershipId: id(1), displayName: "Ana" }, { membershipId: id(2), displayName: "Ben" }],
};
const base: SelfProfileDates = {
  revision: 1, membershipId: viewerId, displayName: "Rae", photoVersion: null, fields: [emptyField],
  layout: { sections: [{ id: id(9), name: "Dates", icon: null, fieldIds: [fieldId], subsections: [] }] }, inactiveEntries: [], celebration: null,
};
const saved: SelfProfileDates = { ...base, fields: [savedField] };

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function stub(handlers: { me?: () => Response; members?: () => Response; put?: (body: unknown) => Response } = {}) {
  const puts: unknown[] = [];
  const fetcher = vi.fn<typeof fetch>((input, init) => {
    const path = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (init?.method === "PUT") {
      const body: unknown = JSON.parse(typeof init.body === "string" ? init.body : "{}");
      puts.push(body);
      return Promise.resolve(handlers.put?.(body) ?? new Response(null, { status: 204 }));
    }
    if (path.endsWith("/members/choices")) return Promise.resolve(handlers.members?.() ?? Response.json(directory));
    return Promise.resolve(handlers.me?.() ?? Response.json(saved));
  });
  vi.stubGlobal("fetch", fetcher);
  return { puts, fetcher, membersCalls: () => fetcher.mock.calls.filter(([input]) => (typeof input === "string" ? input : input instanceof URL ? input.href : input.url).endsWith("/members/choices")).length };
}

function button(label: string) {
  if (label.startsWith("Save ")) {
    const submit = container.querySelector<HTMLButtonElement>(`form[aria-label="${label.slice(5)}"] button[type=submit]`);
    if (!submit) throw new Error("Missing save for " + label);
    return submit;
  }
  const control = [...container.querySelectorAll("button")].find((element) => element.textContent === label);
  if (!control) throw new Error("Missing button " + label);
  return control;
}
function byLabel(label: string) {
  const control = container.querySelector(`[aria-label="${label}"]`);
  if (!(control instanceof HTMLElement)) throw new Error("Missing " + label);
  return control;
}
function selectAt(index: number) {
  const control = container.querySelectorAll("select")[index];
  if (!control) throw new Error("Missing select " + index);
  return control;
}
function audience(value?: string) {
  const control = container.querySelector<HTMLInputElement>(value ? `input[value="${value}"]` : "input[type=radio]:checked");
  if (!control) throw new Error("Missing audience");
  return control;
}
function setSelect(control: HTMLSelectElement, value: string) {
  act(() => {
    control.value = value;
    control.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
async function flush() {
  await act(async () => { await Promise.resolve(); });
}
async function click(element: HTMLElement) {
  await act(async () => { element.click(); await Promise.resolve(); });
}
function render(initial: SelfProfileDates, expand = true) {
  act(() => root.render(<ProfileDateEditor community={community} initial={initial} />));
  if (expand) act(() => container.querySelector<HTMLButtonElement>('.profile-toggle[aria-expanded="false"]')?.click());
}
const rowName = (label: Element) => label.lastElementChild?.textContent;
function checkbox(name: string) {
  const row = [...container.querySelectorAll("label.member-option")].find((label) => rowName(label) === name);
  const input = row?.querySelector("input");
  if (!input) throw new Error("Missing row " + name);
  return input;
}
function type(input: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function recipientPicker() {
  const id = button("Choose members").getAttribute("aria-controls");
  const picker = id ? document.getElementById(id) : null;
  if (!(picker instanceof HTMLFieldSetElement)) throw new Error("Missing recipient picker");
  return picker;
}

it("offers only the audiences the policy allows", () => {
  stub();
  for (const [sharing, options] of [
    ["selected-members", ["only-me", "selected"]],
    ["selected-or-community", ["only-me", "selected", "community"]],
    ["member-chooses", ["only-me", "community"]],
  ] as const) {
    render({ ...base, fields: [{ ...emptyField, sharing }] });
    expect([...container.querySelectorAll<HTMLInputElement>("input[type=radio]")].map((option) => option.value)).toEqual(options);
  }
  render({ ...base, fields: [{ ...emptyField, sharing: "only-me" as const }] });
  expect(container.querySelector("input[type=radio]")).toBeNull();
  expect(container.textContent).toContain("Only me");
});

it("saves the people chosen in the picker with the date", async () => {
  const { puts, membersCalls } = stub({ me: () => Response.json(saved) });
  render(base);
  setSelect(selectAt(0), "01");
  setSelect(selectAt(1), "02");
  await click(audience("selected"));
  expect(container.textContent).toContain("Choose at least one member");
  await click(button("Choose members"));
  expect(membersCalls()).toBe(1);
  expect(document.activeElement).toBe(recipientPicker());
  expect(rowName(container.querySelector("label.member-option") ?? container)).toBe("Ana");
  expect([...container.querySelectorAll("label.member-option")].map(rowName)).not.toContain("Rae");
  await click(checkbox("Ana"));
  await click(checkbox("Ben"));
  expect(container.textContent).toContain("Unsaved → Ana and Ben");
  expect(container.querySelectorAll(".recipient-pill")).toHaveLength(2);
  await click(button("Save Birthday"));
  expect(puts).toEqual([{ expectedRevision: 1, expectedVersion: 0, value: "01-02", shared: false, recipientIds: [id(1), id(2)] }]);
});

it("requires a recipient or an explicit switch back to Only me", async () => {
  const { puts } = stub();
  render(base);
  setSelect(selectAt(0), "01");
  setSelect(selectAt(1), "02");
  await click(audience("selected"));
  await click(button("Save Birthday"));
  expect(puts).toEqual([]);
  await click(audience("only-me"));
  await click(button("Save Birthday"));
  expect(puts).toEqual([{ expectedRevision: 1, expectedVersion: 0, value: "01-02", shared: false, recipientIds: [] }]);
});

it("applies removals on save and resets the audience when the date changes", async () => {
  const { puts } = stub();
  render(saved);
  expect(audience().value).toBe("selected");
  await click(byLabel("Remove Ana"));
  expect(container.textContent).toContain("Unsaved → Ben");
  expect(puts).toEqual([]);
  expect(document.activeElement).toBe(byLabel("Remove Ben"));
  await click(button("Save Birthday"));
  expect(puts).toEqual([{ expectedRevision: 1, expectedVersion: 1, value: "01-02", shared: false, recipientIds: [id(2)] }]);

  render({ ...saved, revision: 2 });
  setSelect(selectAt(1), "03");
  expect(audience().value).toBe("only-me");
});

it("searches a long list, keeps pills visible, and closes with Escape or Done", async () => {
  const { puts } = stub();
  render(saved);
  await click(button("Choose members"));
  await flush();
  const search = container.querySelector('input[type="search"]');
  if (!(search instanceof HTMLInputElement)) throw new Error("Missing search");
  type(search, "jo");
  expect(container.querySelector('[role="status"]')?.textContent).toBe("Showing 2 of 12 members · 2 selected");
  expect(container.querySelectorAll("label.member-option")).toHaveLength(2);
  expect(container.querySelectorAll(".recipient-pill")).toHaveLength(2);
  const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
  act(() => { search.dispatchEvent(enter); });
  expect(enter.defaultPrevented).toBe(true);
  expect(puts).toEqual([]);
  type(search, "zzz");
  expect(container.textContent).toContain("No matching members. Try a different name.");
  const picker = recipientPicker();
  act(() => { picker.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  expect(picker.isConnected).toBe(false);
  expect(document.activeElement).toBe(button("Choose members"));
  await click(button("Choose members"));
  const reopenedPicker = recipientPicker();
  await click(button("Done"));
  expect(reopenedPicker.isConnected).toBe(false);
  expect(document.activeElement).toBe(button("Choose members"));
});

it("tells apart members who share a name", async () => {
  stub();
  render(saved);
  await click(button("Choose members"));
  await flush();
  const links = [...container.querySelectorAll(".member-picker a")].filter((link) => link.textContent === "View profile");
  expect(links.map((link) => link.getAttribute("aria-label"))).toEqual([
    "View profile for Jo (opens in a new tab)", "View profile for Jo (opens in a new tab)",
  ]);
  expect(links[0]?.getAttribute("target")).toBe("_blank");
});

it("drops unavailable picks, keeps the draft, and refetches after a rejected save", async () => {
  const { puts, membersCalls } = stub({
    put: () => Response.json({ code: "PROFILE_DATE_RECIPIENTS_UNAVAILABLE" }, { status: 409 }),
    members: () => Response.json({ ...directory, members: directory.members.filter(({ membershipId }) => membershipId !== id(2)) }),
  });
  render(saved);
  await click(button("Choose members"));
  await flush();
  await click(checkbox("Cy"));
  const before = membersCalls();
  await click(button("Save Birthday"));
  await flush();
  expect(puts).toHaveLength(1);
  expect(membersCalls()).toBe(before + 1);
  expect(container.querySelector('[role="alert"]')?.textContent)
    .toBe("Some selected members are no longer available. Review who can see Birthday and save again.");
  expect(audience().value).toBe("selected");
  expect([...container.querySelectorAll(".recipient-pill")].map((pill) => pill.textContent)).toEqual(["Ana×", "Cy×"]);
});

it("shows a directory failure with a retry while saved pills still work", async () => {
  let fail = true;
  stub({ members: () => fail ? new Response(null, { status: 500 }) : Response.json(directory) });
  render(saved);
  await click(button("Choose members"));
  await flush();
  expect(container.textContent).toContain("We couldn’t load members.");
  expect(container.querySelectorAll(".recipient-pill")).toHaveLength(2);
  await click(byLabel("Remove Ben"));
  expect(container.querySelectorAll(".recipient-pill")).toHaveLength(1);
  fail = false;
  await click(button("Try again"));
  await flush();
  expect(container.textContent).not.toContain("We couldn’t load members.");
  expect(container.querySelectorAll("label.member-option").length).toBeGreaterThan(5);
});

it("keeps only people present in both the draft and the latest version", async () => {
  const latest: SelfProfileDates = {
    ...saved, revision: 2, fields: [{ ...savedField, version: 2, recipients: [
      { membershipId: id(2), displayName: "Ben" }, { membershipId: id(3), displayName: "Cy" }] }],
  };
  stub({ put: () => Response.json({ code: "PROFILE_DATE_ENTRY_STALE" }, { status: 409 }), me: () => Response.json(latest) });
  render(saved);
  await click(byLabel("Remove Ben"));
  await click(button("Choose members"));
  await click(checkbox("Dee"));
  await click(button("Save Birthday"));
  await click(button("Refresh"));
  await click(button("Use latest version with my draft"));
  await click(audience("selected"));
  expect(container.querySelectorAll(".recipient-pill")).toHaveLength(0);
});

it("reloads the member list when Refresh is used after the picker has loaded it", async () => {
  const { membersCalls } = stub();
  render(saved);
  await click(button("Choose members"));
  await flush();
  expect(membersCalls()).toBe(1);
  await click(button("Refresh"));
  await flush();
  expect(membersCalls()).toBe(2);
});

it("distinguishes saved recipients from edits and never restores a removed grant on recovery", async () => {
  const latest = { ...saved, fields: [{ ...savedField, version: 2, recipients: savedField.recipients.slice(1) }] };
  stub({ me: () => Response.json(latest) });
  render(saved, false);
  const row = container.querySelector<HTMLButtonElement>("button[aria-expanded=false]");
  expect(row?.textContent).toContain("Saved · Ana and Ben");
  act(() => row?.click());
  setSelect(selectAt(1), "03");
  expect(container.textContent).toContain("Unsaved → Only me");
  await click(button("Refresh"));
  await click(button("Use latest version with my draft"));
  expect(selectAt(1).value).toBe("03");
  expect(container.querySelector<HTMLInputElement>('input[value="only-me"]')?.checked).toBe(true);
  act(() => container.querySelector<HTMLInputElement>('input[value="selected"]')?.click());
  expect(container.querySelectorAll(".recipient-pill")).toHaveLength(1);
  expect(container.querySelector(".recipient-pill")?.textContent).toBe("Ben×");
});

it("explains an owner restriction and preserves the new date without recipients", async () => {
  const { puts } = stub({
    me: () => Response.json({ ...saved, revision: 2, fields: [{ ...savedField, sharing: "only-me", recipients: [] }] }),
  });
  render(saved);
  setSelect(selectAt(1), "03");
  await click(audience("selected"));
  await click(button("Refresh"));
  expect(container.textContent).toContain("The owner keeps this field private");
  expect(button("Save Birthday").disabled).toBe(true);
  await click(button("Use latest version with my draft"));
  expect(container.querySelector("input[type=radio]")).toBeNull();
  await click(button("Save Birthday"));
  expect(puts).toEqual([{ expectedRevision: 2, expectedVersion: 1, value: "01-03", shared: false, recipientIds: [] }]);
});

it.each([true, false])("checks the exact recipient set after a lost save response (match %s)", async (matches) => {
  const recipients = matches ? [...savedField.recipients].reverse() : savedField.recipients.slice(0, 1);
  const { puts } = stub({
    put: () => new Response(null, { status: 503 }),
    me: () => Response.json({ ...saved, fields: [{ ...savedField, value: "02-02", version: 2, recipients }] }),
  });
  render(saved);
  await flush();
  setSelect(selectAt(0), "02");
  await click(audience("selected"));
  await click(button("Save Birthday"));
  await click(button("Refresh"));
  expect(puts).toHaveLength(1);
  expect(container.textContent).not.toContain("another device");
  expect(container.querySelector(".profile-toggle")?.getAttribute("aria-expanded")).toBe(matches ? "false" : "true");
  if (!matches) {
    await click(button("Use latest version with my draft"));
    expect(audience().value).toBe("only-me");
    await click(audience("selected"));
    expect(Array.from(container.querySelectorAll(".recipient-pill"), (pill) => pill.textContent)).toEqual(["Ana×"]);
  }
});
