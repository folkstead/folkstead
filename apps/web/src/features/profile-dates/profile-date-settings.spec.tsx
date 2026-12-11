import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { Community } from "../../../../../libs/contracts/src/community";
import { updateProfileDateSettingsSchema } from "../../../../../libs/contracts/src/profile-dates";
import type { ProfileDateSettings } from "../../../../../libs/contracts/src/profile-dates";
import { ProfileDateSettingsPage } from "./profile-date-settings";

const community: Community = {
  id: "635e6d96-edfa-417a-976d-5e7df718e19f", slug: "sunday-table", name: "Sunday Table", purpose: "Share food.",
  guidelines: "Make room for everyone.", theme: "clay", hasLogo: false, membership: { displayName: "North", role: "owner" },
};

const birthday = "20000000-0000-4000-8000-000000000001";
const firstMeeting = "20000000-0000-4000-8000-000000000002";
const soberDate = "20000000-0000-4000-8000-000000000003";
const anniversary = "20000000-0000-4000-8000-000000000004";
const initial: ProfileDateSettings = {
  enabled: true,
  revision: 7,
  fields: [
    { id: birthday, name: "Birthday", helpText: "", format: "month-day", archived: false },
    { id: firstMeeting, name: "First meeting", helpText: "", format: "full-date", archived: false },
    { id: soberDate, name: "Sober date", helpText: "", format: "full-date", archived: false },
    { id: anniversary, name: "Anniversary", helpText: "", format: "month-day", archived: false },
  ],
  layout: {
    fieldIds: [birthday],
    sections: [{
      id: "30000000-0000-4000-8000-000000000001", name: "Milestones", fieldIds: [firstMeeting, anniversary],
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
    return Array.from(container.querySelectorAll('aside[aria-label="Sample member view"] dt'), (node) => node.textContent);
  }
  try {
    act(() => root.render(<ProfileDateSettingsPage community={community} initial={initial} />));
    expect(previewOrder()).toEqual(["Birthday", "First meeting", "Anniversary", "Sober date"]);
    const field = container.querySelector('[aria-label="Anniversary"]');
    if (!field) throw new Error("Missing Anniversary field");
    const moveUp = button(field, "Move Anniversary up");
    expect(moveUp.title).toBe("Move Anniversary up");
    expect(moveUp.querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(container.querySelector("select")).toBeNull();
    expect(container.querySelector('[aria-label="Archive Anniversary"]')).toBeNull();
    act(() => button(field, "Edit Anniversary").click());
    expect(field.querySelector("select")).not.toBeNull();
    expect(button(field, "Archive Anniversary").disabled).toBe(false);
    expect(document.activeElement).toBe(field.querySelector("input"));
    act(() => button(field, "Done").click());
    expect(field.querySelector("select")).toBeNull();
    expect(document.activeElement).toBe(button(field, "Edit Anniversary"));

    act(() => button(container, "Add date").click());
    expect(button(field, "Edit Anniversary").getAttribute("aria-disabled")).toBe("true");
    const addFormat = container.querySelector("select");
    if (!addFormat) throw new Error("Missing format for new date");
    act(() => {
      addFormat.value = "full-date";
      addFormat.dispatchEvent(new Event("change", { bubbles: true }));
    });
    act(() => moveUp.click());
    expect(container.querySelector("select")).toBe(addFormat);
    expect(addFormat.value).toBe("full-date");
    expect(document.activeElement).toBe(button(field, "Edit Anniversary"));
    expect(container.querySelector('[role="status"]')?.textContent).toMatch(/Anniversary moved to position 1/);
    expect(previewOrder()).toEqual(["Birthday", "Anniversary", "First meeting", "Sober date"]);
    act(() => button(container, "Cancel").click());
    expect(document.activeElement).toBe(button(container, "Add date"));

    const sectionActions = container.querySelector<HTMLElement>('summary[aria-label="Actions for Milestones"]');
    if (!sectionActions) throw new Error("Missing section actions");
    act(() => sectionActions.click());
    act(() => button(container, "Remove section Milestones").click());
    expect(previewOrder()).toEqual(["Birthday", "Anniversary", "First meeting", "Sober date"]);
    await act(() => { button(container, "Save changes").click(); return Promise.resolve(); });
    const body = requests[0]?.body;
    if (typeof body !== "string") throw new Error("Missing settings update");
    expect(updateProfileDateSettingsSchema.parse(JSON.parse(body))).toEqual({
      enabled: true, expectedRevision: 7, fields: initial.fields,
      layout: { fieldIds: [birthday, anniversary, firstMeeting, soberDate], sections: [] },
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
