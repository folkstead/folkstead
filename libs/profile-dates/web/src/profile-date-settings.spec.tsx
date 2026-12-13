import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Community } from "@folkstead/contracts/community";
import { updateProfileDateSettingsSchema } from "#profile-dates/contracts";
import type { ProfileDateSettings } from "#profile-dates/contracts";
import type * as UnsavedChanges from "@folkstead/ui/unsaved-changes";
import { ProfileDateSettingsPage } from "./profile-date-settings";

// jsdom does not implement the modal methods.
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); this.querySelector("input")?.focus(); };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute("open"); };
});

// The leave guard needs a router and is tested in libs/ui; here it only reports whether the page asked it to block.
vi.mock("@folkstead/ui/unsaved-changes", async (importOriginal) => ({
  ...await importOriginal<typeof UnsavedChanges>(),
  UnsavedChangesGuard: ({ when }: { when: boolean }) => <i data-unsaved-guard={String(when)} hidden />,
}));

const community: Community = {
  id: "635e6d96-edfa-417a-976d-5e7df718e19f", slug: "sunday-table", name: "Sunday Table", purpose: "Share food.",
  guidelines: "Make room for everyone.", theme: "clay", timeZone: "UTC", hasLogo: false, features: ["members-directory"], membership: { displayName: "North", role: "owner" },
};

/** The member preview: the real profile and Edit Profile form, fed the draft. */
const memberPreview = (scope: ParentNode) => {
  const found = scope.querySelector('section[aria-label="Member preview"]');
  if (!found) throw new Error("Missing member preview");
  return found;
};
const sampleNames = (scope: ParentNode) => Array.from(memberPreview(scope).querySelectorAll(".profile-facts dt"), (node) => node.textContent);
const sampleValue = (scope: ParentNode, name: string) => Array.from(memberPreview(scope).querySelectorAll(".profile-facts > div"))
  .find((row) => row.querySelector("dt")?.textContent === name)?.querySelector("dd")?.textContent;
const sampleForm = (scope: ParentNode) => {
  const found = memberPreview(scope).querySelector<HTMLFieldSetElement>("fieldset.date-sample");
  if (!found) throw new Error("Missing the sample Edit Profile form");
  return found;
};

const birthday = "20000000-0000-4000-8000-000000000001";
const firstMeeting = "20000000-0000-4000-8000-000000000002";
const soberDate = "20000000-0000-4000-8000-000000000003";
const anniversary = "20000000-0000-4000-8000-000000000004";
const datesSection = "30000000-0000-4000-8000-000000000009";
const initial: ProfileDateSettings = {
  revision: 7,
  fields: [
    { id: birthday, name: "Birthday", helpText: "", type: "date", format: "month-day", archived: false, required: false, sharing: "member-chooses" },
    { id: firstMeeting, name: "First meeting", helpText: "", type: "date", format: "full-date", archived: false, required: false, sharing: "member-chooses" },
    { id: soberDate, name: "Sober date", helpText: "", type: "date", format: "full-date", archived: false, required: false, sharing: "only-me" },
    { id: anniversary, name: "Anniversary", helpText: "", type: "date", format: "month-day", archived: false, required: false, sharing: "member-chooses" },
  ],
  layout: {
    sections: [{ id: datesSection, name: "Dates", icon: null, fieldIds: [birthday], subsections: [] }, {
      id: "30000000-0000-4000-8000-000000000001", name: "Milestones", icon: null, fieldIds: [firstMeeting, anniversary],
      subsections: [{ id: "30000000-0000-4000-8000-000000000002", name: "Recovery", fieldIds: [soberDate] }],
    }],
  },
};

it("previews reordered and flattened fields and keeps the versioned draft until an explicit reload", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const latest = { ...initial, revision: 8 };
  const requests: RequestInit[] = [];
  vi.stubGlobal("fetch", vi.fn((path: string, init?: RequestInit) => {
    expect(path).toBe(`/api/communities/${community.id}/profile-dates/settings`);
    if (init) requests.push(init);
    return Promise.resolve(init?.method === "PUT"
      ? Response.json({ code: "PROFILE_DATE_SETTINGS_STALE" }, { status: 409 })
      : Response.json(latest));
  }));
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  function button(scope: ParentNode, name: string) {
    const found = Array.from(scope.querySelectorAll("button")).find((candidate) =>
      (candidate.getAttribute("aria-label") ?? candidate.textContent?.trim()) === name);
    if (!found) throw new Error("Missing button " + name);
    return found;
  }
  function previewOrder() {
    return sampleNames(container);
  }
  try {
    act(() => root.render(<ProfileDateSettingsPage community={community} initial={initial} />));
    const toolbox = container.querySelector('[aria-label="Widget Toolbox"]');
    expect(toolbox).not.toBeNull();
    const dialog = () => {
      const found = container.querySelector("dialog[open]");
      if (!found) throw new Error("Missing inspector dialog");
      return found;
    };
    expect(container.querySelector("dialog")).toBeNull();
    expect(container.querySelector('[aria-label="Property Inspector"]')).toBeNull();
    expect(container.querySelector(".save-bar")).toBeNull();
    expect(previewOrder()).toEqual(["Birthday", "First meeting", "Anniversary", "Sober date"]);
    expect(button(container, "Edit Birthday").textContent).toContain("Month and day · Only Me or Community Members");
    expect(button(container, "Edit Sober date").textContent).toContain("Full date · Only Me");
    expect(Array.from(memberPreview(container).querySelectorAll(".profile-facts dd"), (item) => item.textContent)).toEqual([
      "March 14", "March 14, 1990", "March 14", "March 14, 1990",
    ]);
    expect(memberPreview(container).textContent).toContain("Sample Member");
    const field = container.querySelector('[aria-label="Anniversary"]');
    if (!field) throw new Error("Missing Anniversary field");
    const moveUp = button(field, "Move Anniversary up");
    expect(moveUp.title).toBe("Move Anniversary up");
    expect(moveUp.querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(container.querySelector("select")).toBeNull();
    expect(container.querySelector('[aria-label="Archive Anniversary"]')).toBeNull();
    act(() => button(field, "Edit Anniversary").click());
    expect(dialog().querySelector("select")).not.toBeNull();
    expect(dialog().getAttribute("aria-labelledby")).toBe(dialog().querySelector("h3")?.id);
    expect(button(dialog(), "Archive Anniversary").disabled).toBe(false);
    expect(document.activeElement).toBe(dialog().querySelector("input"));
    act(() => button(dialog(), "Discard").click());
    expect(container.querySelector("dialog")).toBeNull();
    expect(document.activeElement).toBe(button(field, "Edit Anniversary"));
    act(() => moveUp.click());
    expect(document.activeElement).toBe(button(field, "Edit Anniversary"));
    expect(container.querySelector('p.sr-only[role="status"]')?.textContent).toMatch(/Anniversary moved to position 1/);
    expect(previewOrder()).toEqual(["Birthday", "Anniversary", "First meeting", "Sober date"]);

    act(() => button(toolbox ?? container, "Add date").click());
    expect(container.querySelector('[aria-label="Pending date widget"]')).not.toBeNull();
    expect(button(field, "Edit Anniversary").getAttribute("aria-disabled")).toBe("true");
    expect(button(field, "Move Anniversary down").disabled).toBe(true);
    expect(button(container, "Save changes").disabled).toBe(true);
    const addFormat = Array.from(dialog().querySelectorAll("select"))
      .find((select) => select.labels?.[0]?.textContent === "Date format");
    if (!addFormat) throw new Error("Missing format for new date");
    act(() => {
      addFormat.value = "full-date";
      addFormat.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(addFormat.value).toBe("full-date");
    act(() => button(container, "Cancel").click());
    expect(container.querySelector('[aria-label="Pending date widget"]')).toBeNull();
    expect(document.activeElement).toBe(button(toolbox ?? container, "Add date"));

    act(() => button(container, "Edit section Milestones").click());
    expect(dialog().querySelector("input")?.value).toBe("Milestones");
    act(() => button(dialog(), "Remove section Milestones").click());
    expect(container.querySelector("dialog")).toBeNull();
    expect(container.querySelector('p.sr-only[role="status"]')?.textContent).toBe("Milestones removed. Its fields moved to Dates.");
    expect(document.activeElement).toBe(button(container, "Edit section Dates"));
    expect(previewOrder()).toEqual(["Birthday", "Anniversary", "First meeting", "Sober date"]);
    await act(() => { button(container, "Save changes").click(); return Promise.resolve(); });
    const body = requests[0]?.body;
    if (typeof body !== "string") throw new Error("Missing settings update");
    expect(updateProfileDateSettingsSchema.parse(JSON.parse(body))).toEqual({
      expectedRevision: 7, fields: initial.fields,
      layout: { sections: [{ id: datesSection, name: "Dates", icon: null, fieldIds: [birthday, anniversary, firstMeeting, soberDate], subsections: [] }] },
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/draft is still here/);
    expect(previewOrder()).toEqual(["Birthday", "Anniversary", "First meeting", "Sober date"]);
    await act(() => { button(container, "Discard draft and reload").click(); return Promise.resolve(); });
    expect(previewOrder()).toEqual(["Birthday", "First meeting", "Anniversary", "Sober date"]);
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("offers four sharing policies and warns only when saving removes an audience the saved policy allowed", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const both = { ...initial, fields: initial.fields.map((field) => field.type === "date" && field.id === birthday
    ? { ...field, sharing: "selected-or-community" as const } : field) };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() => root.render(<ProfileDateSettingsPage community={community} initial={both} />));
    expect(Array.from(container.querySelectorAll("button")).find((candidate) => candidate.getAttribute("aria-label") === "Edit Birthday")?.textContent)
      .toContain("Month and day · Only Me, Selected Members, or Community Members");
    act(() => Array.from(container.querySelectorAll("button")).find((candidate) => candidate.getAttribute("aria-label") === "Edit Birthday")?.click());
    const select = Array.from(container.querySelectorAll("select")).find((candidate) => candidate.labels?.[0]?.textContent === "Sharing options");
    if (!select) throw new Error("Missing Sharing options");
    expect(Array.from(select.options, (option) => option.textContent)).toEqual([
      "Only Me", "Only Me or Selected Members", "Only Me or Community Members", "Only Me, Selected Members, or Community Members",
    ]);
    const hint = () => select.closest("div")?.textContent ?? "";
    expect(hint()).toContain("Members can choose Only Me, pick specific members, or share with Community Members.");
    expect(hint()).not.toContain("Saving this clears");
    for (const [value, sentence] of [
      ["member-chooses", "Saving this clears members’ Selected Members choices for this field."],
      ["selected-members", "Saving this clears members’ Community Members choices for this field."],
    ]) {
      act(() => {
        select.value = value ?? "";
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      expect(hint()).toContain(sentence);
    }
    act(() => {
      select.value = "only-me";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(hint()).toContain("Saving Only Me clears existing sharing choices for this field.");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("compares sharing warnings with the last saved policy, not the policy loaded at page open", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let stored: ProfileDateSettings = initial;
  vi.stubGlobal("fetch", vi.fn((_path: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      const body = updateProfileDateSettingsSchema.parse(JSON.parse(typeof init.body === "string" ? init.body : "{}"));
      stored = { revision: stored.revision + 1, fields: body.fields, layout: body.layout };
    }
    return Promise.resolve(Response.json(stored));
  }));
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const choose = (value: string) => {
    const select = Array.from(container.querySelectorAll("select")).find((candidate) => candidate.labels?.[0]?.textContent === "Sharing options");
    if (!select) throw new Error("Missing Sharing options");
    act(() => {
      select.value = value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    return select.closest("div")?.textContent ?? "";
  };
  try {
    act(() => root.render(<ProfileDateSettingsPage community={community} initial={initial} />));
    act(() => Array.from(container.querySelectorAll("button")).find((candidate) => candidate.getAttribute("aria-label") === "Edit Birthday")?.click());
    expect(choose("selected-or-community")).not.toContain("Saving this clears");
    await act(async () => {
      Array.from(container.querySelectorAll<HTMLButtonElement>("dialog button")).find((candidate) => candidate.textContent === "Save")?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.querySelector("dialog")).toBeNull();
    act(() => Array.from(container.querySelectorAll("button")).find((candidate) => candidate.getAttribute("aria-label") === "Edit Birthday")?.click());
    expect(choose("member-chooses")).toContain("Saving this clears members\u2019 Selected Members choices for this field.");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("lets the owner choose a section icon and saves it with the layout", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const requests: RequestInit[] = [];
  vi.stubGlobal("fetch", vi.fn((_path: string, init?: RequestInit) => {
    if (init) requests.push(init);
    return Promise.resolve(Response.json(initial));
  }));
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const named = (name: string) => {
    const found = Array.from(container.querySelectorAll("button")).find((candidate) => (candidate.getAttribute("aria-label") ?? candidate.textContent?.trim()) === name);
    if (!found) throw new Error("Missing button " + name);
    return found;
  };
  const picker = () => container.querySelector('[role="group"][aria-labelledby]');
  try {
    act(() => root.render(<ProfileDateSettingsPage community={community} initial={initial} />));
    expect(picker()).toBeNull();
    act(() => named("Edit section Milestones").click());
    const group = picker();
    if (!group) throw new Error("Missing icon picker");
    const label = group.getAttribute("aria-labelledby");
    expect(document.getElementById(label ?? "")?.textContent).toBe("Icon");
    const buttons = Array.from(group.querySelectorAll("button"));
    expect(buttons).toHaveLength(16);
    expect(buttons.slice(0, 3).map((item) => item.getAttribute("aria-label"))).toEqual(["Calendar", "Cake", "Heart"]);
    expect(buttons.map((item) => item.getAttribute("aria-label"))).toContain("Graduation cap");
    expect(buttons.every((item) => item.getAttribute("aria-pressed") !== null)).toBe(true);
    expect(buttons.filter((item) => item.getAttribute("aria-pressed") === "true").map((item) => item.getAttribute("aria-label"))).toEqual(["Calendar"]);
    expect(container.textContent).toContain("Shown beside the section name on member profiles.");

    act(() => named("Graduation cap").click());
    expect(buttons.filter((item) => item.getAttribute("aria-pressed") === "true").map((item) => item.getAttribute("aria-label"))).toEqual(["Graduation cap"]);
    act(() => named("Graduation cap").click());
    expect(named("Graduation cap").getAttribute("aria-pressed")).toBe("true");

    expect(requests.filter(({ method }) => method === "PUT")).toHaveLength(0);
    await act(() => { named("Save").click(); return Promise.resolve(); });
    const body = requests.find(({ method }) => method === "PUT")?.body;
    if (typeof body !== "string") throw new Error("Missing settings update");
    expect(updateProfileDateSettingsSchema.parse(JSON.parse(body)).layout.sections[1]).toMatchObject({ name: "Milestones", icon: "graduation-cap" });
    expect(container.querySelector("dialog")).toBeNull();

    act(() => named("Edit section Milestones").click());
    act(() => named("Add subsection").click());
    expect(picker()).toBeNull();
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

function render(initialSettings: ProfileDateSettings) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(<ProfileDateSettingsPage community={community} initial={initialSettings} />));
  const named = (name: string) => {
    const found = Array.from(container.querySelectorAll("button")).find((candidate) => (candidate.getAttribute("aria-label") ?? candidate.textContent?.trim()) === name);
    if (!found) throw new Error("Missing button " + name);
    return found;
  };
  const sectionNames = () => Array.from(container.querySelectorAll(".date-stack .date-group > .date-group-header button.date-group-name"),
    (node) => node.textContent);
  const cleanup = () => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  };
  return { container, named, sectionNames, cleanup };
}

it("starts an empty layout with a Dates section that is not an unsaved change and can't be removed", async () => {
  const requests: RequestInit[] = [];
  const { container, named, sectionNames, cleanup } = render({ revision: 0, fields: [], layout: { sections: [] } });
  vi.stubGlobal("fetch", vi.fn((_path: string, init?: RequestInit) => {
    if (init) requests.push(init);
    const body = typeof init?.body === "string" ? init.body : "{}";
    const saved = updateProfileDateSettingsSchema.parse(JSON.parse(body));
    return Promise.resolve(Response.json({ revision: 1, fields: saved.fields, layout: saved.layout }));
  }));
  try {
    expect(container.textContent).not.toContain("Main List");
    expect(sectionNames()).toEqual(["Dates"]);
    expect(container.querySelector("form")?.hasAttribute("data-release-editing")).toBe(false);
    act(() => named("Edit section Dates").click());
    expect(named("Remove section Dates").disabled).toBe(true);
    expect(container.textContent).toContain("A layout needs at least one section.");
    expect(container.querySelector(".save-bar")).toBeNull();
    act(() => named("Add section").click());
    await act(() => { named("Save changes").click(); return Promise.resolve(); });
    const body = requests[0]?.body;
    if (typeof body !== "string") throw new Error("Missing settings update");
    expect(updateProfileDateSettingsSchema.parse(JSON.parse(body)).layout.sections)
      .toMatchObject([{ name: "Dates", icon: null, fieldIds: [] }, { name: "New section" }]);
  } finally {
    cleanup();
  }
});

it("moves a removed first section's dates to the next section and restores archived dates to the first section", () => {
  const second = "30000000-0000-4000-8000-000000000008";
  const { container, named, sectionNames, cleanup } = render({
    revision: 1,
    fields: [
      { id: birthday, type: "date", name: "Birthday", helpText: "", format: "month-day", archived: false, required: false, sharing: "member-chooses" },
      { id: anniversary, type: "date", name: "Anniversary", helpText: "", format: "month-day", archived: false, required: false, sharing: "member-chooses" },
      { id: soberDate, type: "date", name: "Sober date", helpText: "", format: "full-date", archived: true, required: false, sharing: "only-me" },
    ],
    layout: { sections: [
      { id: datesSection, name: "Dates", icon: null, fieldIds: [birthday], subsections: [] },
      { id: second, name: "Later", icon: null, fieldIds: [anniversary], subsections: [] },
    ] },
  });
  const order = () => sampleNames(container);
  try {
    act(() => named("Restore Sober date").click());
    expect(order()).toEqual(["Birthday", "Sober date", "Anniversary"]);
    expect(container.querySelector('p.sr-only[role="status"]')?.textContent).toBe("Sober date restored to Dates.");
    act(() => named("Edit section Dates").click());
    act(() => named("Remove section Dates").click());
    expect(sectionNames()).toEqual(["Later"]);
    expect(order()).toEqual(["Anniversary", "Birthday", "Sober date"]);
    expect(document.activeElement).toBe(named("Edit section Later"));
  } finally {
    cleanup();
  }
});

it("starts a newly added date at the most open sharing policy", () => {
  const { container, named, cleanup } = render(initial);
  try {
    act(() => named("Add date").click());
    const select = Array.from(container.querySelectorAll("select")).find((candidate) => candidate.labels?.[0]?.textContent === "Sharing options");
    if (!select) throw new Error("Missing Sharing options");
    expect(select.value).toBe("selected-or-community");
    expect(select.selectedOptions[0]?.textContent).toBe("Only Me, Selected Members, or Community Members");
  } finally {
    cleanup();
  }
});

const volunteer = "40000000-0000-4000-8000-000000000001";
const optionIds = ["50000000-0000-4000-8000-000000000001", "50000000-0000-4000-8000-000000000002", "50000000-0000-4000-8000-000000000003"];
const withChoice: ProfileDateSettings = {
  revision: 3,
  fields: [
    ...initial.fields,
    {
      id: volunteer, type: "choice", name: "Volunteer interests", helpText: "Tick what you like.", archived: false, required: false, sharing: "community-visible", selection: "multiple",
      options: [{ id: optionIds[0] ?? "", label: "Can host" }, { id: optionIds[1] ?? "", label: "Can drive" }, { id: optionIds[2] ?? "", label: "Can set up" }],
    },
  ],
  layout: { sections: initial.layout.sections.map((section, index) => index === 0 ? { ...section, fieldIds: [...section.fieldIds, volunteer] } : section) },
};


function mount(settings: ProfileDateSettings) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const requests: RequestInit[] = [];
  let stored = settings;
  vi.stubGlobal("fetch", vi.fn((_path: string, init?: RequestInit) => {
    if (init) requests.push(init);
    if (init?.method === "PUT") {
      const body = updateProfileDateSettingsSchema.parse(JSON.parse(typeof init.body === "string" ? init.body : "{}"));
      stored = { revision: stored.revision + 1, fields: body.fields, layout: body.layout };
    }
    return Promise.resolve(Response.json(stored));
  }));
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(<ProfileDateSettingsPage community={community} initial={settings} />));
  const button = (name: string, scope: ParentNode = container) => {
    const found = Array.from(scope.querySelectorAll("button")).find((candidate) => (candidate.getAttribute("aria-label") ?? candidate.textContent?.trim()) === name);
    if (!found) throw new Error("Missing button " + name);
    return found;
  };
  const input = (label: string) => {
    const found = container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)
      ?? Array.from(container.querySelectorAll("input")).find((candidate) => candidate.labels?.[0]?.textContent === label);
    if (!found) throw new Error("Missing input " + label);
    return found;
  };
  const type = (field: HTMLInputElement, value: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const inspector = () => {
    const found = container.querySelector("dialog[open]");
    if (!found) throw new Error("Missing inspector dialog");
    return found;
  };
  const dispose = () => { act(() => root.unmount()); container.remove(); vi.unstubAllGlobals(); };
  /** Clicks a button that saves to the server and waits for the request to finish. */
  const submit = (name: string, scope?: ParentNode) => act(async () => { button(name, scope).click(); await Promise.resolve(); });
  return { container, requests, button, input, type, inspector, submit, dispose };
}

it("offers Community Visible only while adding a choice field and never for dates", () => {
  const view = mount(withChoice);
  try {
    expect(Array.from(view.container.querySelectorAll('[aria-label="Widget Toolbox"] button'), (item) => item.getAttribute("aria-label")))
      .toEqual(["Add date", "Add text", "Add link", "Add choice", "Add phone", "Add email"]);
    expect(view.container.querySelector('[aria-label="Widget Toolbox"]')?.textContent).toContain("Tip: Drag a widget into the layout, or select it to add one.");
    const toolboxButtons = Array.from(view.container.querySelectorAll('[aria-label="Widget Toolbox"] button'));
    expect(toolboxButtons.map((item) => item.textContent)).toEqual(["Date", "Text", "Link", "Choice", "Phone", "Email"]);
    expect(toolboxButtons.every((item) => item.querySelector("svg") !== null)).toBe(true);
    const birthday = view.button("Edit Birthday");
    expect(birthday.querySelector(".date-field-type svg")).not.toBeNull();
    expect(birthday.getAttribute("aria-label")).toBe("Edit Birthday");
    act(() => view.button("Add choice").click());
    expect(view.container.querySelector('[aria-label="Pending choice widget"]')?.textContent).toBe("New choice Pending");
    const inspector = view.inspector;
    expect(inspector().querySelector("h3")?.textContent).toBe("Add Choice Field");
    expect(inspector().textContent).toContain("Community Visible");
    expect(inspector().textContent).toContain("Sharing is fixed when you add the field.");
    expect(Array.from(inspector().querySelectorAll("select"), (item) => item.labels?.[0]?.textContent)).toEqual(["Selection"]);
    act(() => view.button("Cancel").click());
    act(() => view.button("Add date").click());
    const select = Array.from(inspector().querySelectorAll("select")).find((item) => item.labels?.[0]?.textContent === "Sharing options");
    expect(Array.from(select?.options ?? [], (option) => option.textContent).join("|")).not.toContain("Community Visible");
    expect(inspector().textContent).not.toContain("Community Visible");
    act(() => view.button("Cancel").click());
    act(() => view.button("Edit Birthday").click());
    expect(inspector().textContent).not.toContain("Community Visible");
    act(() => view.button("Edit Volunteer interests").click());
    expect(inspector().querySelector("h3")?.textContent).toBe("Choice Field");
    expect(inspector().textContent).toContain("Community Visible · Sharing fixed");
    expect(Array.from(inspector().querySelectorAll("select"), (item) => item.labels?.[0]?.textContent)).toEqual(["Move to"]);
    act(() => view.button("Add widget to Dates").click());
    expect(Array.from(view.container.querySelectorAll(".date-add-menu-popup button"), (item) => item.textContent))
      .toEqual(["Date", "Text", "Link", "Choice", "Phone", "Email"]);
    expect(Array.from(view.container.querySelectorAll(".date-add-menu-popup button")).every((item) => item.querySelector("svg") !== null)).toBe(true);
  } finally {
    view.dispose();
  }
});

it("edits, reorders, and removes options and warns that removal drops members' choices", async () => {
  const view = mount(withChoice);
  try {
    act(() => view.button("Edit Volunteer interests").click());
    const inspector = view.inspector;
    expect(inspector().textContent).toContain("Members can pick any that apply.");
    expect(["Option 1", "Option 2", "Option 3"].map((label) => view.input(label).value)).toEqual(["Can host", "Can drive", "Can set up"]);
    expect(inspector().textContent).not.toContain("Saving removes");
    view.type(view.input("Option 1"), "Can lead");
    act(() => view.button("Move Can lead down", inspector()).click());
    expect(["Option 1", "Option 2", "Option 3"].map((label) => view.input(label).value)).toEqual(["Can drive", "Can lead", "Can set up"]);
    expect(sampleValue(view.container, "Volunteer interests")).toBe("Can hostCan drive");
    act(() => view.button("Remove Can drive", inspector()).click());
    expect(inspector().textContent).toContain("Saving removes “Can drive” from members’ profiles.");
    expect(view.requests.filter(({ method }) => method === "PUT")).toHaveLength(0);
    await view.submit("Save", inspector());
    expect(view.container.querySelector("dialog")).toBeNull();
    expect(sampleValue(view.container, "Volunteer interests")).toBe("Can leadCan set up");
    const body = view.requests.find(({ method }) => method === "PUT")?.body;
    if (typeof body !== "string") throw new Error("Missing settings update");
    const saved = updateProfileDateSettingsSchema.parse(JSON.parse(body)).fields.find(({ id }) => id === volunteer);
    expect(saved).toMatchObject({ type: "choice", options: [{ id: optionIds[0], label: "Can lead" }, { id: optionIds[2], label: "Can set up" }] });
  } finally {
    view.dispose();
  }
});

it("limits a field to twenty options", () => {
  const view = mount(withChoice);
  try {
    act(() => view.button("Edit Volunteer interests").click());
    for (let count = 3; count < 20; count += 1) act(() => view.button("Add option").click());
    expect(view.container.querySelectorAll('input[aria-label^="Option "]')).toHaveLength(20);
    expect(view.button("Add option").disabled).toBe(true);
    expect(view.inspector().textContent).toContain("A field can have up to 20 options.");
  } finally {
    view.dispose();
  }
});

it("requires a name and distinct options before adding", async () => {
  const view = mount(withChoice);
  try {
    act(() => view.button("Add choice").click());
    await view.submit("Add field");
    expect(view.inspector().textContent).toContain("Enter a field name.");
    view.type(view.input("Field name"), "Skills");
    await view.submit("Add field");
    expect(view.inspector().textContent).toContain("Enter a label for each option.");
    view.type(view.input("Option 1"), "Cooking");
    act(() => view.button("Add option").click());
    view.type(view.input("Option 2"), " cooking ");
    await view.submit("Add field");
    expect(view.inspector().textContent).toContain("Use a different label for each option.");
    act(() => view.button("Remove Cooking").click());
    act(() => view.button("Remove cooking").click());
    await view.submit("Add field");
    expect(view.inspector().textContent).toContain("Add at least one option.");
    act(() => view.button("Add option").click());
    view.type(view.input("Option 1"), "Cooking");
    await view.submit("Add field");
    expect(view.container.querySelector('[aria-label="Pending choice widget"]')).toBeNull();
    expect(view.container.querySelector('[aria-label="Skills"]')).not.toBeNull();
    expect(view.container.querySelector("dialog")).toBeNull();
    expect(view.container.querySelector(".save-bar")).toBeNull();
    const body = view.requests.find(({ method }) => method === "PUT")?.body;
    if (typeof body !== "string") throw new Error("Missing settings update");
    const added = updateProfileDateSettingsSchema.parse(JSON.parse(body)).fields.at(-1);
    expect(added).toMatchObject({ type: "choice", name: "Skills", sharing: "community-visible", archived: false, options: [{ label: "Cooking" }] });
  } finally {
    view.dispose();
  }
});

it("shows the first two options on the sample profile and every option on the sample form", () => {
  const view = mount(withChoice);
  try {
    expect(sampleValue(view.container, "Volunteer interests")).toBe("Can hostCan drive");
    act(() => view.button("Edit form").click());
    const form = sampleForm(view.container);
    expect(form.disabled).toBe(true);
    expect(form.textContent).toContain("Tick what you like.");
    expect(Array.from(form.querySelectorAll<HTMLInputElement>("input[type=checkbox]"), (box) => box.labels?.[0]?.textContent))
      .toEqual(expect.arrayContaining(["Can host", "Can drive", "Can set up"]));
    expect(view.button("Edit Volunteer interests").textContent).toContain("Choice · Community Visible");
  } finally {
    view.dispose();
  }
});

const selectOf = (scope: ParentNode, label: string) => {
  const found = Array.from(scope.querySelectorAll("select")).find((item) => item.labels?.[0]?.textContent === label);
  if (!found) throw new Error("Missing select " + label);
  return found;
};
const choose = (select: HTMLSelectElement, value: string) => act(() => {
  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
});
const savedFields = (view: ReturnType<typeof mount>) => {
  const body = view.requests.find(({ method }) => method === "PUT")?.body;
  if (typeof body !== "string") throw new Error("Missing settings update");
  return updateProfileDateSettingsSchema.parse(JSON.parse(body)).fields;
};

it("adds a multiline Text field whose length is fixed once it is added", async () => {
  const view = mount(initial);
  try {
    act(() => view.button("Add text").click());
    expect(view.container.querySelector('[aria-label="Pending text widget"]')?.textContent).toBe("New text Pending");
    const inspector = view.inspector;
    expect(inspector().querySelector("h3")?.textContent).toBe("Add Text Field");
    const length = selectOf(inspector(), "Length");
    expect(Array.from(length.options, (option) => option.textContent)).toEqual(["Short \u2014 up to 100 characters", "Multiline \u2014 up to 1,000 characters"]);
    expect(length.value).toBe("short");
    expect(inspector().textContent).toContain("Length is fixed when you add the field.");
    expect(inspector().textContent).toContain("Community Visible");
    expect(inspector().textContent).toContain("Sharing is fixed when you add the field.");
    choose(length, "multiline");
    view.type(view.input("Field name"), "About me");
    await view.submit("Add field");
    expect(view.container.querySelector('[aria-label="Pending text widget"]')).toBeNull();
    expect(view.container.querySelector("dialog")).toBeNull();
    expect(view.button("Edit About me").textContent).toContain("Multiline text \u00b7 Community Visible");
    act(() => view.button("Edit About me").click());
    expect(inspector().querySelector("h3")?.textContent).toBe("Text Field");
    expect(inspector().textContent).toContain("Multiline \u00b7 Length fixed");
    expect(inspector().textContent).toContain("Community Visible \u00b7 Sharing fixed");
    expect(Array.from(inspector().querySelectorAll("select"), (item) => item.labels?.[0]?.textContent)).toEqual(["Move to"]);
    expect(sampleValue(view.container, "About me")).toBe("A longer sample answer.\nIt can run over several lines.");
    expect(savedFields(view).at(-1)).toMatchObject({ type: "text", format: "multiline", name: "About me", sharing: "community-visible", archived: false });
  } finally {
    view.dispose();
  }
});

it("adds a short Text field by default and previews a short sample answer", async () => {
  const view = mount(initial);
  try {
    act(() => view.button("Add text").click());
    view.type(view.input("Field name"), "Home town");
    await view.submit("Add field");
    expect(view.button("Edit Home town").textContent).toContain("Short text \u00b7 Community Visible");
    act(() => view.button("Edit Home town").click());
    expect(view.inspector().textContent).toContain("Short \u00b7 Length fixed");
    expect(sampleValue(view.container, "Home town")).toBe("A short sample answer");
    expect(savedFields(view).at(-1)).toMatchObject({ type: "text", format: "short", name: "Home town" });
  } finally {
    view.dispose();
  }
});

it("adds a Link field with Community Visible sharing and no other setting", async () => {
  const view = mount(initial);
  try {
    act(() => view.button("Add link").click());
    const inspector = view.inspector;
    expect(view.container.querySelector('[aria-label="Pending link widget"]')?.textContent).toBe("New link Pending");
    expect(inspector().querySelector("h3")?.textContent).toBe("Add Link Field");
    expect(inspector().textContent).toContain("Members enter an https link.");
    expect(inspector().textContent).toContain("Community Visible");
    expect(inspector().textContent).toContain("Sharing is fixed when you add the field.");
    expect(inspector().querySelectorAll("select")).toHaveLength(0);
    view.type(view.input("Field name"), "Website");
    await view.submit("Add field");
    expect(view.button("Edit Website").textContent).toContain("Link \u00b7 Community Visible");
    act(() => view.button("Edit Website").click());
    expect(inspector().querySelector("h3")?.textContent).toBe("Link Field");
    expect(inspector().textContent).toContain("Community Visible \u00b7 Sharing fixed");
    expect(sampleValue(view.container, "Website")).toBe("example.com");
    expect(savedFields(view).at(-1)).toMatchObject({ type: "link", name: "Website", sharing: "community-visible", archived: false });
  } finally {
    view.dispose();
  }
});

it("adds a single-select Choice whose selection is fixed once it is added", async () => {
  const view = mount(initial);
  try {
    act(() => view.button("Add choice").click());
    const inspector = view.inspector;
    const selection = selectOf(inspector(), "Selection");
    expect(Array.from(selection.options, (option) => option.textContent)).toEqual(["Multiple \u2014 members pick any", "Single \u2014 members pick one"]);
    expect(selection.value).toBe("multiple");
    expect(inspector().textContent).toContain("Selection is fixed when you add the field.");
    expect(inspector().textContent).toContain("Members can pick any that apply.");
    choose(selection, "single");
    expect(inspector().textContent).toContain("Members pick one.");
    expect(inspector().textContent).not.toContain("Members can pick any that apply.");
    view.type(view.input("Field name"), "Preferred contact");
    view.type(view.input("Option 1"), "Chat");
    act(() => view.button("Add option").click());
    view.type(view.input("Option 2"), "Phone");
    await view.submit("Add field");
    expect(view.button("Edit Preferred contact").textContent).toContain("Single choice \u00b7 Community Visible");
    act(() => view.button("Edit Preferred contact").click());
    expect(inspector().textContent).toContain("Single selection \u00b7 Selection fixed");
    expect(inspector().textContent).toContain("Members pick one.");
    expect(Array.from(inspector().querySelectorAll("select"), (item) => item.labels?.[0]?.textContent)).toEqual(["Move to"]);
    expect(sampleValue(view.container, "Preferred contact")).toBe("Chat");
    expect(savedFields(view).at(-1)).toMatchObject({ type: "choice", selection: "single", name: "Preferred contact" });
  } finally {
    view.dispose();
  }
});

it("shows a saved multiple Choice's fixed selection and offers no selection select", () => {
  const view = mount(withChoice);
  try {
    act(() => view.button("Edit Volunteer interests").click());
    expect(view.inspector().textContent).toContain("Multiple selection \u00b7 Selection fixed");
    expect(Array.from(view.inspector().querySelectorAll("select"), (item) => item.labels?.[0]?.textContent)).toEqual(["Move to"]);
  } finally {
    view.dispose();
  }
});

it("adds each widget kind from a section's add menu", () => {
  const view = mount(initial);
  try {
    for (const [label, heading] of [
      ["Text", "Add Text Field"], ["Link", "Add Link Field"], ["Choice", "Add Choice Field"], ["Date", "Add Date Field"],
      ["Phone", "Add Phone Field"], ["Email", "Add Email Field"],
    ] as const) {
      act(() => view.button("Add widget to Dates").click());
      act(() => view.button(label, view.container.querySelector(".date-add-menu-popup") ?? view.container).click());
      expect(view.inspector().querySelector("h3")?.textContent).toBe(heading);
      act(() => view.button("Cancel").click());
    }
  } finally {
    view.dispose();
  }
});

it("adds Phone and Email widgets with the Date sharing policies and shows them in the sample member view", async () => {
  const view = mount(initial);
  try {
    for (const [kind, label, noun] of [["phone", "Phone", "number"], ["email", "Email", "email address"]] as const) {
      act(() => view.button(`Add ${kind}`).click());
      expect(view.container.querySelector(`[aria-label="Pending ${kind} widget"]`)?.textContent).toBe(`New ${kind} Pending`);
      const inspector = view.inspector;
      expect(inspector().querySelector("h3")?.textContent).toBe(`Add ${label} Field`);
      const select = Array.from(inspector().querySelectorAll("select")).find((item) => item.labels?.[0]?.textContent === "Sharing options");
      expect(select?.value).toBe("selected-or-community");
      expect(Array.from(select?.options ?? [], (option) => option.textContent))
        .toEqual(["Only Me", "Only Me or Selected Members", "Only Me or Community Members", "Only Me, Selected Members, or Community Members"]);
      expect(Array.from(inspector().querySelectorAll("select"), (item) => item.labels?.[0]?.textContent)).toEqual(["Sharing options"]);
      act(() => {
        if (select) {
          select.value = "selected-members";
          select.dispatchEvent(new Event("change", { bubbles: true }));
        }
      });
      expect(inspector().textContent).toContain(`pick specific members for this ${noun}.`);
      view.type(view.input("Field name"), label === "Phone" ? "Mobile" : "Contact email");
      await view.submit("Add field");
    }
    expect(view.button("Edit Mobile").textContent).toContain("Phone · Only Me or Selected Members");
    expect(view.button("Edit Contact email").textContent).toContain("Email · Only Me or Selected Members");
    expect(sampleNames(view.container)).toContain("Mobile");
    expect(sampleValue(view.container, "Mobile")).toBe("(202) 555-0100");
    expect(sampleValue(view.container, "Contact email")).toBe("member@example.com");
    act(() => view.button("Edit Mobile").click());
    expect(view.inspector().textContent).toContain("Phone Field");
    expect(view.inspector().textContent).not.toContain("Format fixed");
    act(() => view.button("Discard").click());
    act(() => view.button("Add widget to Dates").click());
    expect(Array.from(view.container.querySelectorAll(".date-add-menu-popup button"), (item) => item.textContent))
      .toEqual(["Date", "Text", "Link", "Choice", "Phone", "Email"]);
  } finally {
    view.dispose();
  }
});

it("opens the inspector as a named dialog, and Discard closes it and returns focus to the row", () => {
  const view = mount(initial);
  try {
    expect(view.container.querySelector("dialog")).toBeNull();
    act(() => view.button("Edit Birthday").click());
    const dialog = view.inspector();
    expect(dialog.getAttribute("aria-labelledby")).toBe(dialog.querySelector("h3")?.id);
    expect(dialog.querySelector("h3")?.textContent).toBe("Date Field");
    expect(view.container.textContent).not.toContain("Property Inspector");
    expect(Array.from(dialog.querySelectorAll("button"), (item) => item.textContent)).toEqual(expect.arrayContaining(["Discard", "Save"]));
    expect(Array.from(dialog.querySelectorAll("button"), (item) => item.textContent)).not.toContain("Done");
    act(() => view.button("Discard", dialog).click());
    expect(view.container.querySelector("dialog")).toBeNull();
    expect(document.activeElement).toBe(view.button("Edit Birthday"));
    act(() => view.button("Edit section Dates").click());
    expect(view.inspector().querySelector("h3")?.textContent).toBe("Section");
    act(() => { view.inspector().dispatchEvent(new Event("cancel", { cancelable: true })); });
    expect(view.container.querySelector("dialog")).toBeNull();
    expect(document.activeElement).toBe(view.button("Edit section Dates"));
  } finally {
    view.dispose();
  }
});

it("buffers edits in the dialog: Discard and Escape revert them, and the draft and page bar stay untouched", () => {
  const view = mount(initial);
  try {
    act(() => view.button("Edit Birthday").click());
    view.type(view.input("Field name"), "Born");
    expect(view.container.querySelector(".save-bar")).toBeNull();
    expect(memberPreview(view.container).textContent).not.toContain("Born");
    expect(view.container.querySelector("form")?.hasAttribute("data-release-editing")).toBe(false);
    // Actions that change the saved layout wait while the dialog holds unsaved edits.
    expect(view.button("Archive Born").disabled).toBe(true);
    expect(view.inspector().textContent).toContain("Save or discard your changes");
    act(() => view.button("Discard").click());
    expect(view.container.querySelector("dialog")).toBeNull();
    expect(view.button("Edit Birthday")).toBeDefined();
    act(() => view.button("Edit Birthday").click());
    expect(view.input("Field name").value).toBe("Birthday");
    view.type(view.input("Field name"), "Born");
    act(() => { view.inspector().dispatchEvent(new Event("cancel", { cancelable: true })); });
    expect(view.container.querySelector("dialog")).toBeNull();
    expect(view.button("Edit Birthday")).toBeDefined();
    expect(view.requests.filter(({ method }) => method === "PUT")).toHaveLength(0);
  } finally {
    view.dispose();
  }
});

it("saves a field's edits to the server from the dialog, closes it, and leaves nothing unsaved", async () => {
  const view = mount(initial);
  try {
    act(() => view.button("Edit Birthday").click());
    view.type(view.input("Field name"), "Born");
    await view.submit("Save", view.inspector());
    expect(view.container.querySelector("dialog")).toBeNull();
    expect(view.container.querySelector(".save-bar")).toBeNull();
    expect(document.activeElement).toBe(view.button("Edit Born"));
    const body = view.requests.find(({ method }) => method === "PUT")?.body;
    if (typeof body !== "string") throw new Error("Missing settings update");
    expect(updateProfileDateSettingsSchema.parse(JSON.parse(body))).toMatchObject({ expectedRevision: 7 });
    expect(savedFields(view).find(({ id }) => id === birthday)).toMatchObject({ name: "Born" });
    expect(sampleNames(view.container)).toContain("Born");
  } finally {
    view.dispose();
  }
});

it("keeps the dialog open with inline errors when a field's edit is invalid or the server refuses it", async () => {
  const view = mount(initial);
  try {
    act(() => view.button("Edit Birthday").click());
    view.type(view.input("Field name"), " ");
    await view.submit("Save", view.inspector());
    expect(view.inspector().textContent).toContain("Enter a field name.");
    expect(view.requests.filter(({ method }) => method === "PUT")).toHaveLength(0);
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json({ code: "PROFILE_DATE_SETTINGS_STALE" }, { status: 409 }))));
    view.type(view.input("Field name"), "Born");
    await view.submit("Save", view.inspector());
    expect(view.container.querySelector("dialog[open]")).not.toBeNull();
    expect(view.inspector().querySelector('[role="alert"]')?.textContent).toMatch(/draft is still here/);
    expect(view.button("Discard draft and reload", view.inspector())).toBeDefined();
    expect(view.input("Field name").value).toBe("Born");
    expect(view.container.querySelector(".save-bar-messages")).toBeNull();
  } finally {
    view.dispose();
  }
});

it("cancels a new field on Escape and returns focus to the toolbox tile", () => {
  const view = mount(initial);
  try {
    act(() => view.button("Add text").click());
    expect(view.inspector().querySelector("h3")?.textContent).toBe("Add Text Field");
    act(() => { view.inspector().dispatchEvent(new Event("cancel", { cancelable: true })); });
    expect(view.container.querySelector("dialog")).toBeNull();
    expect(view.container.querySelector('[aria-label="Pending text widget"]')).toBeNull();
    expect(document.activeElement).toBe(view.button("Add text"));
  } finally {
    view.dispose();
  }
});

it("keeps the dialog open with an inline error when the new field has no name", () => {
  const view = mount(initial);
  try {
    act(() => view.button("Add text").click());
    act(() => view.button("Add field", view.inspector()).click());
    expect(view.inspector().textContent).toContain("Enter a field name.");
    expect(view.container.querySelector('[aria-label="Pending text widget"]')).not.toBeNull();
    expect(view.requests.filter(({ method }) => method === "PUT")).toHaveLength(0);
  } finally {
    view.dispose();
  }
});

it("saves a section's name from the dialog", async () => {
  const view = mount(initial);
  try {
    act(() => view.button("Edit section Milestones").click());
    view.type(view.input("Section name"), "Moments");
    expect(view.button("Remove section Milestones").disabled).toBe(true);
    await view.submit("Save", view.inspector());
    expect(view.container.querySelector("dialog")).toBeNull();
    expect(document.activeElement).toBe(view.button("Edit section Moments"));
    const body = view.requests.find(({ method }) => method === "PUT")?.body;
    if (typeof body !== "string") throw new Error("Missing settings update");
    expect(updateProfileDateSettingsSchema.parse(JSON.parse(body)).layout.sections[1]).toMatchObject({ name: "Moments" });
  } finally {
    view.dispose();
  }
});

it("opens the dialog on the unnamed field when Save changes finds one", () => {
  const view = mount({ ...initial, fields: initial.fields.map((field) => field.id === birthday ? { ...field, name: "" } : field) });
  try {
    act(() => view.button("Move Anniversary up").click());
    expect(view.container.querySelector("dialog")).toBeNull();
    act(() => view.button("Save changes").click());
    expect(view.inspector().querySelector("h3")?.textContent).toBe("Date Field");
    expect(view.inspector().textContent).toContain("Enter a field name.");
    expect(view.requests.filter(({ method }) => method === "PUT")).toHaveLength(0);
  } finally {
    view.dispose();
  }
});

describe("Required fields", () => {
  const countsPath = `/api/communities/${community.id}/profile-dates/required-counts`;
  const requiredBirthday: ProfileDateSettings = {
    ...initial, fields: initial.fields.map((field) => field.id === birthday ? { ...field, required: true } : field),
  };
  const checkbox = (container: HTMLElement) => {
    const found = [...container.querySelectorAll("label")].find((label) => label.textContent === "Required")?.querySelector("input");
    if (!found) throw new Error("Missing Required checkbox");
    return found;
  };
  const settle = () => act(async () => { await Promise.resolve(); });

  it("offers a Required checkbox for every type, sent with the saved settings, and marks the sample form", async () => {
    const requests: unknown[] = [];
    const { container, named, cleanup } = render(withChoice);
    vi.stubGlobal("fetch", vi.fn((_path: string, init?: RequestInit) => {
      const saved = updateProfileDateSettingsSchema.parse(JSON.parse(typeof init?.body === "string" ? init.body : "{}"));
      requests.push(saved.fields);
      return Promise.resolve(Response.json({ revision: 8, fields: saved.fields, layout: saved.layout }));
    }));
    try {
      act(() => named("Edit form").click());
      expect(sampleForm(container).textContent).not.toContain("Required");
      for (const name of ["Edit Birthday", "Edit Volunteer interests"]) {
        act(() => named(name).click());
        expect(checkbox(container).checked).toBe(false);
      }
      act(() => checkbox(container).click());
      expect(sampleForm(container).textContent).not.toContain("Required");
      await act(() => { named("Save").click(); return Promise.resolve(); });
      const forms = [...sampleForm(container).querySelectorAll("form")];
      expect(forms.filter((form) => form.textContent?.includes("Required.")).map((form) => form.getAttribute("aria-label"))).toEqual(["Volunteer interests"]);
      expect(sampleForm(container).textContent).toContain("complete this detail: Volunteer interests.");
      expect(JSON.stringify(requests[0])).toContain('"required":true');
      expect(JSON.stringify(requests[0]).match(/"required":true/g)).toHaveLength(1);
    } finally {
      cleanup();
    }
  });

  it("lets an owner require a new field before adding it", async () => {
    const { container, named, cleanup } = render(initial);
    vi.stubGlobal("fetch", vi.fn((_path: string, init?: RequestInit) => {
      const saved = updateProfileDateSettingsSchema.parse(JSON.parse(typeof init?.body === "string" ? init.body : "{}"));
      return Promise.resolve(Response.json({ revision: 8, fields: saved.fields, layout: saved.layout }));
    }));
    try {
      act(() => named("Add text").click());
      expect(checkbox(container).checked).toBe(false);
      act(() => checkbox(container).click());
      expect(checkbox(container).checked).toBe(true);
      const name = [...container.querySelectorAll("input")].find((input) => input.labels?.[0]?.textContent?.startsWith("Field name"));
      if (!name) throw new Error("Missing field name");
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(name, "Home town");
        name.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(() => { named("Add field").click(); return Promise.resolve(); });
      act(() => named("Edit form").click());
      expect(sampleForm(container).querySelector('form[aria-label="Home town"]')?.textContent).toContain("Required");
      act(() => named("Edit Home town").click());
      expect(checkbox(container).checked).toBe(true);
    } finally {
      cleanup();
    }
  });

  it("shows how many members have not completed a saved required field, without names", async () => {
    const answers = [3, 1, 0];
    const asked: string[] = [];
    vi.stubGlobal("fetch", vi.fn((path: string) => {
      asked.push(path);
      return Promise.resolve(Response.json({ fields: [{ fieldId: birthday, missing: answers.shift() ?? 0 }] }));
    }));
    const { container, named, cleanup } = render(requiredBirthday);
    try {
      expect(asked).toEqual([]);
      act(() => named("Edit Birthday").click());
      await settle();
      expect(asked).toEqual([countsPath]);
      expect(container.querySelector("dialog[open]")?.textContent).toContain("3 members haven’t completed this.");
      act(() => checkbox(container).click());
      expect(container.querySelector("dialog[open]")?.textContent).not.toContain("completed this");
    } finally {
      cleanup();
    }
  });

  it.each([[1, "1 member hasn’t completed this."], [0, "Every member has completed this."]])("words a count of %i", async (missing, text) => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json({ fields: [{ fieldId: birthday, missing }] }))));
    const { container, named, cleanup } = render(requiredBirthday);
    try {
      act(() => named("Edit Birthday").click());
      await settle();
      expect(container.querySelector("dialog[open]")?.textContent).toContain(text);
    } finally {
      cleanup();
    }
  });

  it("does not count a field that is not saved as required or fails to load", async () => {
    const fetcher = vi.fn(() => Promise.resolve(new Response(null, { status: 500 })));
    vi.stubGlobal("fetch", fetcher);
    const { container, named, cleanup } = render(requiredBirthday);
    try {
      act(() => named("Edit First meeting").click());
      await settle();
      expect(fetcher).not.toHaveBeenCalled();
      act(() => named("Edit Birthday").click());
      await settle();
      expect(container.querySelector("dialog[open]")?.textContent).toContain("We couldn’t count members.");
      expect(container.querySelector("dialog[open]")?.textContent).not.toContain("Birthday member");
    } finally {
      cleanup();
    }
  });
});

describe("Edit and Preview, the save bar, and the leave guard", () => {
  function mountPage() {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    act(() => root.render(<ProfileDateSettingsPage community={community} initial={initial} />));
    const named = (name: string) => {
      const found = Array.from(container.querySelectorAll("button")).find((candidate) => (candidate.getAttribute("aria-label") ?? candidate.textContent?.trim()) === name);
      if (!found) throw new Error("Missing button " + name);
      return found;
    };
    const cleanup = () => {
      act(() => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    };
    return { container, named, cleanup };
  }
  const hidden = (container: HTMLElement, selector: string) => container.querySelector(selector)?.hasAttribute("hidden");

  it("switches between the editor and the member preview without touching the draft", () => {
    const { container, named, cleanup } = mountPage();
    try {
      expect(named("Edit").getAttribute("aria-pressed")).toBe("true");
      expect(hidden(container, ".date-settings-layout")).toBe(false);
      expect(hidden(container, ".date-preview-pane")).toBe(true);
      act(() => named("Edit Birthday").click());
      act(() => named("Discard").click());
      act(() => named("Preview").click());
      expect(named("Preview").getAttribute("aria-pressed")).toBe("true");
      expect(hidden(container, ".date-settings-layout")).toBe(true);
      expect(hidden(container, ".date-preview-pane")).toBe(false);
      expect(container.querySelector('[data-unsaved-guard="false"]')).not.toBeNull();
      act(() => named("Edit").click());
      expect(hidden(container, ".date-settings-layout")).toBe(false);
      expect(container.querySelector("dialog")).toBeNull();
    } finally {
      cleanup();
    }
  });

  it("previews the profile and the Edit Profile form, which is read-only and shows help, required marks, and sharing choices", () => {
    const required = { ...initial, fields: initial.fields.map((field) => field.id === birthday ? { ...field, required: true, helpText: "Your birth month and day." } : field) };
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    act(() => root.render(<ProfileDateSettingsPage community={community} initial={required} />));
    const named = (name: string) => {
      const found = Array.from(container.querySelectorAll("button")).find((candidate) => candidate.textContent?.trim() === name);
      if (!found) throw new Error("Missing button " + name);
      return found;
    };
    try {
      expect(named("Profile").getAttribute("aria-pressed")).toBe("true");
      expect(sampleNames(container)).toEqual(["Birthday", "First meeting", "Anniversary", "Sober date"]);
      expect(memberPreview(container).querySelector("h1")).toBeNull();
      act(() => named("Edit form").click());
      expect(named("Edit form").getAttribute("aria-pressed")).toBe("true");
      const form = sampleForm(container);
      expect(form.disabled).toBe(true);
      expect(form.querySelectorAll("form")).toHaveLength(4);
      const birthdayForm = form.querySelector('form[aria-label="Birthday"]');
      expect(birthdayForm?.textContent).toContain("Required. Your birth month and day.");
      expect(form.querySelector('form[aria-label="Anniversary"]')?.textContent).not.toContain("Required");
      const sharing = Array.from(birthdayForm?.querySelectorAll("select") ?? []).find((select) => select.labels?.[0]?.textContent === "Who can see Birthday?");
      expect(Array.from(sharing?.options ?? [], (option) => option.textContent)).toEqual(["Only Me", "Community Members"]);
      for (const control of form.querySelectorAll("input, select, textarea, button")) expect(control.matches(":disabled")).toBe(true);
      expect(container.querySelectorAll("form form")).toHaveLength(0);
    } finally {
      act(() => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    }
  });

  it("shows the save bar only while there are unsaved changes, and Discard restores the saved layout", () => {
    const { container, named, cleanup } = mountPage();
    const order = () => sampleNames(container);
    try {
      expect(container.querySelector(".save-bar")).toBeNull();
      act(() => named("Move Anniversary up").click());
      expect(order()).toEqual(["Birthday", "Anniversary", "First meeting", "Sober date"]);
      expect(container.querySelector(".save-bar")?.textContent).toContain("Unsaved changes");
      expect(container.querySelector('[data-unsaved-guard="true"]')).not.toBeNull();
      act(() => named("Preview").click());
      expect(container.querySelector(".save-bar")).not.toBeNull();
      act(() => named("Discard").click());
      expect(order()).toEqual(["Birthday", "First meeting", "Anniversary", "Sober date"]);
      expect(container.querySelector(".save-bar")).toBeNull();
      expect(container.querySelector('[data-unsaved-guard="false"]')).not.toBeNull();
      expect(container.querySelector('p.sr-only[role="status"]')?.textContent).toBe("Changes discarded.");
    } finally {
      cleanup();
    }
  });

  it("counts a pending new field as an unsaved change that Discard cancels", () => {
    const { container, named, cleanup } = mountPage();
    try {
      act(() => named("Add date").click());
      expect(container.querySelector('[aria-label="Pending date widget"]')).not.toBeNull();
      expect(named("Save changes").disabled).toBe(true);
      act(() => named("Discard").click());
      expect(container.querySelector('[aria-label="Pending date widget"]')).toBeNull();
      expect(container.querySelector(".save-bar")).toBeNull();
    } finally {
      cleanup();
    }
  });
});
