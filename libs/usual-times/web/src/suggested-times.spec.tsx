import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SuggestedTimes, suggestedLocalStart } from "./suggested-times";

describe("suggestedLocalStart", () => {
  const monday = new Date("2026-12-14T12:00:00Z");
  it("uses the part's default start on the next matching weekday", () => {
    expect(suggestedLocalStart("thu", "evening", "UTC", monday)).toBe("2026-12-17T18:30");
    expect(suggestedLocalStart("tue", "afternoon", "UTC", monday)).toBe("2026-12-15T14:00");
    expect(suggestedLocalStart("sun", "morning", "UTC", monday)).toBe("2026-12-20T10:00");
  });
  it("goes a week ahead when today is that weekday", () => {
    expect(suggestedLocalStart("mon", "morning", "UTC", monday)).toBe("2026-12-21T10:00");
  });
  it("counts today in the planning zone, not in UTC", () => {
    const lateSunday = new Date("2026-12-13T23:30:00Z"); // Monday already in Auckland, still Sunday in Los Angeles
    expect(suggestedLocalStart("mon", "evening", "Pacific/Auckland", lateSunday)).toBe("2026-12-21T18:30");
    expect(suggestedLocalStart("mon", "evening", "America/Los_Angeles", lateSunday)).toBe("2026-12-14T18:30");
  });
  it("falls back to the browser's date for an invalid zone", () => {
    expect(suggestedLocalStart("fri", "morning", "Not/AZone", monday)).toMatch(/^\d{4}-\d{2}-\d{2}T10:00$/);
  });
});

const respond = vi.fn<(url: string) => Promise<Response>>();
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const onUse = vi.fn<(start: string, label: string) => string>(() => "Thursday evening filled in.");

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.stubGlobal("fetch", vi.fn<typeof fetch>((input) => respond(typeof input === "string" ? input : "")));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

type Props = Partial<Parameters<typeof SuggestedTimes>[0]>;
async function render(props: Props = {}) {
  await act(async () => {
    root.render(<SuggestedTimes communityId="c 1" planningZone="UTC" disabled={false} actionLabel="Add" usedStarts={[]} onUse={onUse} {...props} />);
    await Promise.resolve();
  });
}
const data = {
  membersTotal: 3, membersShared: 2,
  suggestions: [{ day: "thu", part: "evening", suits: 2 }, { day: "mon", part: "morning", suits: 1 }],
};
const button = (name: string) => {
  const control = container.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
  if (!control) throw new Error("Missing button " + name);
  return control;
};

describe("SuggestedTimes", () => {
  it("renders nothing when no one has shared, or when the request fails", async () => {
    respond.mockResolvedValueOnce(Response.json({ membersTotal: 3, membersShared: 0, suggestions: [] }));
    await render();
    expect(container.innerHTML).toBe("");
    respond.mockResolvedValueOnce(new Response("{}", { status: 500 }));
    await render({ communityId: "c2" });
    expect(container.innerHTML).toBe("");
    respond.mockRejectedValueOnce(new Error("offline"));
    await render({ communityId: "c3" });
    expect(container.innerHTML).toBe("");
  });

  it("shows the counts line and one selectable card per suggestion", async () => {
    respond.mockResolvedValueOnce(Response.json(data));
    await render();
    expect(respond.mock.calls[0]?.[0]).toBe("/api/communities/c%201/suggested-times");
    const group = container.querySelector("[role=group]");
    expect(group?.getAttribute("aria-label")).toBe("Suggested times");
    expect(group?.querySelector("h3")?.textContent).toBe("Suggested times");
    expect(group?.textContent).toContain("2 of 3 members shared their usual times.");
    const rows = [...container.querySelectorAll("li")].map((row) => row.textContent);
    expect(rows).toEqual(["Thursday evening Suits 2 of 2", "Monday morning Suits 1 of 2"]);
    expect(button("Add Thursday evening").classList.contains("suggested-card")).toBe(true);
  });

  it("reports the computed start and announces the result", async () => {
    respond.mockResolvedValueOnce(Response.json(data));
    await render();
    await act(async () => { button("Add Thursday evening").click(); await Promise.resolve(); });
    expect(onUse).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d{2}-\d{2}T18:30$/), "Thursday evening");
    expect(container.querySelector("[role=status]")?.textContent).toBe("Thursday evening filled in.");
  });

  it("disables buttons that are full, disabled, or already used", async () => {
    respond.mockImplementation(() => Promise.resolve(Response.json(data)));
    await render({ full: true, fullHint: "All three times are filled. Clear one to add a suggestion." });
    expect(button("Add Monday morning").disabled).toBe(true);
    expect(container.textContent).toContain("All three times are filled. Clear one to add a suggestion.");
    await render({ communityId: "c4", disabled: true });
    expect(button("Add Monday morning").disabled).toBe(true);
    await render({ communityId: "c5", usedStarts: [suggestedLocalStart("thu", "evening", "UTC")] });
    expect(button("Add Thursday evening").disabled).toBe(true);
    expect(button("Add Thursday evening").getAttribute("aria-pressed")).toBe("true");
    expect(button("Add Monday morning").disabled).toBe(false);
  });

  it("clears the previous community's cards even if the next community fails to load", async () => {
    respond.mockResolvedValueOnce(Response.json(data));
    await render();
    expect(container.textContent).toContain("Thursday evening");
    respond.mockRejectedValueOnce(new Error("offline"));
    await render({ communityId: "another" });
    expect(container.innerHTML).toBe("");
  });
});
