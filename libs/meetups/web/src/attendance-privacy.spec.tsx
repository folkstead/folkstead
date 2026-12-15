import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Community } from "@folkstead/contracts/community";
import { NoticeContext } from "#platform/web";
import { attendancePrivacyPart, AttendancePrivacySetting } from "./attendance-privacy";

const community: Community = {
  id: "635e6d96-edfa-417a-976d-5e7df718e19f", slug: "sunday-table", name: "Sunday Table", purpose: "", guidelines: "", theme: "clay", timeZone: "UTC", hasLogo: false, features: ["members-directory", "meetups", "find-a-time", "meetup-feedback", "attendee-names", "chat", "attendance-notices"],
  membership: { displayName: "North", role: "member" },
};
const path = "/api/communities/" + community.id + "/attendance-sharing/me";
const notice = vi.fn<(message: string) => void>();
const onAccessDenied = vi.fn<() => void>();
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

async function show(shown: boolean, respond: () => Response, shownIn: Community = community) {
  fetcher = vi.fn<typeof fetch>(() => Promise.resolve(respond()));
  vi.stubGlobal("fetch", fetcher);
  await act(async () => {
    root.render(<NoticeContext.Provider value={notice}>
      <AttendancePrivacySetting community={shownIn} initial={{ shown }} onAccessDenied={onAccessDenied} />
    </NoticeContext.Provider>);
    await Promise.resolve();
  });
}

const checkbox = () => {
  const input = container.querySelector<HTMLInputElement>("input[type=checkbox]");
  if (!input) throw new Error("Missing checkbox");
  return input;
};
const text = () => container.textContent ?? "";
async function toggle() {
  await act(async () => { checkbox().click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
}
const putBody = () => {
  const body = fetcher.mock.calls.find(([, init]) => init?.method === "PUT")?.[1]?.body;
  return typeof body === "string" ? JSON.parse(body) as unknown : undefined;
};

describe("Privacy section", () => {
  it("is checked by default and explains who sees the name", async () => {
    await show(true, () => Response.json({ shown: true }));
    expect(container.querySelector("label")?.textContent).toBe("Show my name on Meetups I’m attending");
    expect(checkbox().checked).toBe(true);
    expect(text()).toContain("Members of Sunday Table see your name on Meetups you’ve said Yes or Maybe to, and in Chat attendance notices.");
    expect(text()).toContain("Other communities aren’t affected.");
  });

  it("does not mention Chat attendance notices while Attendance Notices is off, though Chat is on", async () => {
    await show(true, () => Response.json({ shown: true }), { ...community, features: community.features.filter((id) => id !== "attendance-notices") });
    expect(text()).toContain("Members of Sunday Table see your name on Meetups you’ve said Yes or Maybe to.");
    expect(text()).not.toContain("Chat");
  });

  it("does not mention Chat attendance notices while Chat is off", async () => {
    await show(true, () => Response.json({ shown: true }), { ...community, features: community.features.filter((id) => id !== "chat" && id !== "attendance-notices") });
    expect(text()).toContain("Members of Sunday Table see your name on Meetups you’ve said Yes or Maybe to. Other communities aren’t affected.");
    expect(text()).not.toContain("Chat");
  });

  it("saves on change with the value it expects to replace, and confirms", async () => {
    await show(true, () => Response.json({ shown: false }));
    await toggle();
    expect(fetcher.mock.calls[0]?.[0]).toBe(path);
    expect(putBody()).toEqual({ shown: false, expectedShown: true });
    expect(checkbox().checked).toBe(false);
    expect(notice).toHaveBeenCalledWith("Your name is hidden on Meetups you’re attending.");
  });

  it("keeps the saved choice visible and disabled until the response arrives", async () => {
    await show(true, () => Response.json({ shown: true }));
    const save = Promise.withResolvers<Response>();
    fetcher.mockReturnValueOnce(save.promise);
    await toggle();
    expect(checkbox().disabled).toBe(true);
    expect(checkbox().checked).toBe(true);
    expect(notice).not.toHaveBeenCalled();
    await act(async () => { save.resolve(Response.json({ shown: false })); await save.promise; });
    expect(checkbox().disabled).toBe(false);
    expect(checkbox().checked).toBe(false);
  });

  it("shows an error beside the setting when the save fails", async () => {
    await show(true, () => Response.json({ code: "BOOM" }, { status: 500 }));
    await toggle();
    expect(text()).toContain("We couldn’t save that. Try again.");
    expect(checkbox().checked).toBe(true);
    expect(notice).not.toHaveBeenCalled();
  });

  it("offers a reload when the setting changed somewhere else", async () => {
    await show(true, () => Response.json({ code: "MEETUP_STALE" }, { status: 409 }));
    await toggle();
    expect(text()).toContain("This setting changed somewhere else.");
    expect(checkbox().disabled).toBe(true);
    fetcher.mockResolvedValueOnce(new Response(null, { status: 500 }));
    const reload = [...container.querySelectorAll("button")].find((item) => item.textContent === "Reload setting");
    await act(async () => { reload?.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(text()).toContain("We couldn’t reload that. Try again.");
    expect(reload?.isConnected).toBe(true);
    fetcher.mockResolvedValueOnce(Response.json({ shown: false }));
    await act(async () => { reload?.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(fetcher.mock.calls.at(-1)?.[1]?.cache).toBe("no-store");
    expect(checkbox().checked).toBe(false);
    expect(text()).not.toContain("changed somewhere else");
  });

  it("hands over when access is lost", async () => {
    await show(true, () => Response.json({ code: "FORBIDDEN" }, { status: 403 }));
    await toggle();
    expect(onAccessDenied).toHaveBeenCalledOnce();
  });

  it("loads the setting for the profile page", async () => {
    fetcher = vi.fn<typeof fetch>(() => Promise.resolve(Response.json({ shown: false })));
    vi.stubGlobal("fetch", fetcher);
    expect(await attendancePrivacyPart.load(community.id, new AbortController().signal)).toEqual({ shown: false });
    expect(fetcher.mock.calls[0]?.[0]).toBe(path);
    expect(fetcher.mock.calls[0]?.[1]?.cache).toBe("no-store");
  });
});
