import { expect, it, vi } from "vitest";
import { act } from "react";
import { container, visit, interact, element, write, button, first, type Handler, mockApi, visitAnother, mockStaff, remountRoot } from "../../journey-harness";

const reportsBase = "/api/communities/" + first.id + "/chat/reports";

const reportId = "9d3a3f3e-5d5b-4a6b-8f4e-1b1c2d3e4f50";

const reportedMessageId = "f2bc488f-2120-4b20-b00d-cf188761c507";

const reportFixture = {
  id: reportId, feed: "community", messageId: reportedMessageId, messageVersion: 1, version: 1,
  submittedAt: "2026-12-10T10:00:00.000Z", expiresAt: "2027-01-09T10:00:00.000Z", expired: false, status: "open", outcome: null,
  resolvedAt: null, note: null, reporterDisplayName: "Ada", reportedDisplayName: "Sam", reason: "Rude to a new member",
  evidence: { text: "Be kind or leave", attachment: null },
};

const reportDetail = { ...reportFixture, liveMessage: { feed: "community", messageId: reportedMessageId, state: "available" } };

const member = { ...first, membership: { displayName: "Guest", role: "member" } };

function mockReports(handler: Handler, community: typeof first | typeof member = first) {
  return mockApi((path, options) => {
    if (path === "/api/communities/" + first.slug) return Response.json(community);
    return handler(path, options);
  });
}

function postBody(options?: RequestInit) {
  return JSON.parse(typeof options?.body === "string" ? options.body : "null") as unknown;
}

function radio(name: string) {
  return Array.from(container.querySelectorAll('input[type="radio"][name="outcome"]'))
    .find((input): input is HTMLInputElement => input instanceof HTMLInputElement && input.parentElement?.textContent?.trim() === name);
}

it("shows the open report count beside Reports on the Admin page, and nothing at zero", async () => {
  mockReports((path) => path === reportsBase + "/summary" ? Response.json({ open: 3 }) : Response.json({}));
  await visit("/c/sunday-table/admin");
  const link = element('nav[aria-label="Admin sections"] a[href$="/admin/reports"]', HTMLAnchorElement);
  expect(link.querySelector(".unread-count")?.textContent).toBe("3");
  expect(link.querySelector(".unread-count")?.getAttribute("aria-hidden")).toBe("true");
  expect(document.getElementById(link.getAttribute("aria-labelledby") ?? "")?.textContent).toContain("Reports");
  expect(document.getElementById(link.getAttribute("aria-labelledby") ?? "")?.textContent).toContain("3 open");
  remountRoot();
  mockReports((path) => path === reportsBase + "/summary" ? Response.json({ open: 0 }) : Response.json({}));
  await visit("/c/sunday-table/admin");
  expect(container.querySelector('nav[aria-label="Admin sections"] .unread-count')).toBeNull();
  expect(document.getElementById(container.querySelector('a[href$="/admin/reports"]')?.getAttribute("aria-labelledby") ?? "")?.textContent).not.toContain("open");
});

it("lists reports newest first with names, dates, status, and Load more", async () => {
  const older = { ...reportFixture, id: "1e6ff0c8-7e5b-4f6a-9d6c-1f6a1b0c2a11", reporterDisplayName: null, expired: true, evidence: null, status: "resolved", outcome: "no-action", resolvedAt: "2026-12-11T10:00:00.000Z" };
  const requests: string[] = [];
  mockReports((path) => {
    requests.push(path);
    if (path === reportsBase) return Response.json({ items: [reportFixture], nextCursor: "next-page" });
    if (path === reportsBase + "?cursor=next-page") return Response.json({ items: [older], nextCursor: null });
    return Response.json({});
  });
  await visit("/c/sunday-table/admin/reports");
  expect(container.querySelector("h1")?.textContent).toBe("Reports");
  expect(container.querySelector(".eyebrow")?.textContent).toBe("Sunday Table");
  expect(container.querySelector('nav[aria-label="Breadcrumb"] a')?.textContent).toBe("Admin");
  const rows = () => Array.from(container.querySelectorAll(".report-rows > li"));
  expect(rows()).toHaveLength(1);
  expect(rows()[0]?.textContent).toContain("Ada reported Sam");
  expect(rows()[0]?.textContent).toContain("Community Chat");
  expect(rows()[0]?.textContent).toContain("Expires");
  expect(rows()[0]?.textContent).toContain("Open");
  expect(rows()[0]?.querySelector("a")?.getAttribute("href")).toBe("/c/sunday-table/admin/reports/" + reportId);
  await interact(() => button("Load more")?.click());
  expect(rows()).toHaveLength(2);
  expect(rows()[1]?.textContent).toContain("Former member reported Sam");
  expect(rows()[1]?.textContent).toContain("Evidence expired");
  expect(rows()[1]?.textContent).toContain("Resolved");
  expect(button("Load more")).toBeUndefined();
  expect(requests).toContain(reportsBase + "?cursor=next-page");
});

it("shows an empty state when there are no reports", async () => {
  mockReports((path) => path === reportsBase ? Response.json({ items: [], nextCursor: null }) : Response.json({}));
  await visit("/c/sunday-table/admin/reports");
  expect(container.querySelector(".empty h2")?.textContent).toBe("No reports");
});

it("shows a report with its reported text, reason, and links, and resolves it once with one key", async () => {
  const posts: Array<[string, RequestInit | undefined]> = [];
  mockReports((path, options) => {
    if (path === reportsBase + "/" + reportId + "/resolve") {
      posts.push([path, options]);
      return Response.json({ ...reportDetail, status: "resolved", version: 2, outcome: "message-removed", note: "Removed it", resolvedAt: "2026-12-11T12:00:00.000Z" });
    }
    if (path === reportsBase + "/" + reportId) return Response.json(reportDetail);
    return Response.json({});
  });
  await visit("/c/sunday-table/admin/reports/" + reportId);
  expect(container.querySelector("h1")?.textContent).toBe("Report Details");
  expect(container.querySelector('nav[aria-label="Breadcrumb"] a[href$="/reports"]')?.textContent).toBe("Reports");
  expect(container.querySelector("blockquote")?.textContent).toBe("Be kind or leave");
  expect(container.textContent).toContain("Rude to a new member");
  expect(container.textContent).toContain("Reported by Ada about a message from Sam.");
  expect(container.querySelector('a[href="/c/sunday-table/chat?message=' + reportedMessageId + '"]')?.textContent).toBe("View message in Chat");
  expect(container.querySelector('a[href="/c/sunday-table/admin/members-and-invitations"]')?.textContent).toBe("Members & Invitations");
  expect(container.textContent).toContain("Resolving a report records the outcome only.");
  const legend = container.querySelector("fieldset legend")?.textContent;
  expect(legend).toBe("Outcome");
  expect(Array.from(container.querySelectorAll('input[name="outcome"]'), (input) => input.parentElement?.textContent?.trim())).toEqual(["No action needed", "Message removed", "Member access changed"]);
  expect(button("Mark resolved")?.disabled).toBe(true);
  await interact(() => radio("Message removed")?.click());
  await interact(() => write("textarea", "Removed it"));
  await interact(() => button("Mark resolved")?.click());
  expect(posts).toHaveLength(1);
  expect(postBody(posts[0]?.[1])).toEqual({ outcome: "message-removed", expectedVersion: 1, note: "Removed it" });
  expect(new Headers(posts[0]?.[1]?.headers).get("idempotency-key")).toMatch(/^[0-9a-f-]{36}$/);
  expect(container.querySelector("form")).toBeNull();
  expect(container.textContent).toContain("Message removed");
  expect(container.textContent).toContain("Removed it");
  expect(container.textContent).toContain("Report resolved.");
  expect(document.activeElement?.textContent).toBe("Resolved");
});

it("says when the reported text has expired and when the message is gone", async () => {
  mockReports((path) => path === reportsBase + "/" + reportId
    ? Response.json({ ...reportDetail, expired: true, evidence: null, reason: null, liveMessage: { feed: "community", messageId: reportedMessageId, state: "removed" } })
    : Response.json({}));
  await visit("/c/sunday-table/admin/reports/" + reportId);
  expect(container.querySelector("blockquote")).toBeNull();
  expect(container.textContent).toMatch(/The reported text expired on .+ and is no longer available\./);
  expect(container.textContent).toContain("The message was removed.");
  expect(container.textContent).toContain("Evidence expired");
  expect(container.querySelector('a[href*="message="]')).toBeNull();
});

it("refreshes a report that was resolved elsewhere and says so", async () => {
  let resolved = false;
  mockReports((path) => {
    if (path === reportsBase + "/" + reportId + "/resolve") return Response.json({ code: "CHAT_REPORT_VERSION_CONFLICT" }, { status: 409 });
    if (path === reportsBase + "/" + reportId) {
      return Response.json(resolved ? { ...reportDetail, status: "resolved", version: 2, outcome: "no-action", resolvedAt: "2026-12-11T12:00:00.000Z" } : reportDetail);
    }
    return Response.json({});
  });
  await visit("/c/sunday-table/admin/reports/" + reportId);
  await interact(() => radio("No action needed")?.click());
  resolved = true;
  await interact(() => button("Mark resolved")?.click());
  expect(container.textContent).toContain("This report was already resolved.");
  expect(container.textContent).toContain("No action needed");
  expect(container.querySelector("form")).toBeNull();
});

it("keeps the choice and retries with the same key after a failed resolve", async () => {
  const keys: Array<string | null> = [];
  let calls = 0;
  mockReports((path, options) => {
    if (path === reportsBase + "/" + reportId + "/resolve") {
      keys.push(new Headers(options?.headers).get("idempotency-key"));
      return ++calls === 1 ? new Response(null, { status: 500 }) : Response.json({ ...reportDetail, status: "resolved", version: 2, outcome: "no-action", resolvedAt: "2026-12-11T12:00:00.000Z" });
    }
    return path === reportsBase + "/" + reportId ? Response.json(reportDetail) : Response.json({});
  });
  await visit("/c/sunday-table/admin/reports/" + reportId);
  await interact(() => radio("No action needed")?.click());
  await interact(() => button("Mark resolved")?.click());
  expect(container.querySelector("[role=alert]")?.textContent).toBe("We couldn’t resolve this report. Try again.");
  expect(radio("No action needed")?.checked).toBe(true);
  await interact(() => button("Mark resolved")?.click());
  expect(keys[1]).toBe(keys[0]);
  expect(container.querySelector("form")).toBeNull();
});

it("keeps the Reports pages away from members who are not owners", async () => {
  const fetcher = mockReports(() => Response.json({}), member);
  await visit("/c/sunday-table/admin/reports");
  expect(container.querySelector("main h1")?.textContent).toBe("This page is unavailable.");
  await visitAnother("/c/sunday-table/admin/reports/" + reportId);
  expect(container.querySelector("main h1")?.textContent).toBe("This page is unavailable.");
  expect(fetcher.mock.calls.some(([path]) => String(path).includes("/chat/reports"))).toBe(false);
});

it("lists the member's own reports with status, dates, and a link to the message", async () => {
  mockReports((path) => path === "/api/communities/" + first.id + "/chat/reports/mine" ? Response.json({ items: [
    { id: reportId, feed: "community", messageId: reportedMessageId, submittedAt: "2026-12-10T10:00:00.000Z", expiresAt: "2027-01-09T10:00:00.000Z", status: "open" },
    { id: "1e6ff0c8-7e5b-4f6a-9d6c-1f6a1b0c2a11", feed: "announcements", messageId: "0922a235-86a7-4b9f-8b69-bbd81dc6b17d", submittedAt: "2026-12-01T10:00:00.000Z", expiresAt: "2026-12-31T10:00:00.000Z", status: "resolved" },
  ] }) : Response.json({}), member);
  await visit("/c/sunday-table/chat/reports/mine");
  await act(() => vi.dynamicImportSettled());
  expect(container.querySelector("h1")?.textContent).toBe("My Reports");
  expect(container.querySelector(".eyebrow")?.textContent).toBe("Sunday Table");
  expect(container.querySelector("main a.back-link")?.textContent).toBe("Back to Chat");
  const rows = Array.from(container.querySelectorAll(".report-rows > li"));
  expect(rows.map((row) => row.querySelector("strong")?.textContent)).toEqual(["Community Chat", "Announcements"]);
  expect(rows.map((row) => row.querySelector(".chip")?.textContent)).toEqual(["Open", "Resolved"]);
  expect(rows[0]?.textContent).toContain("Expires");
  expect(rows[0]?.querySelector("a")?.getAttribute("href")).toBe("/c/sunday-table/chat?message=" + reportedMessageId);
  expect(rows[1]?.querySelector("a")?.getAttribute("href")).toBe("/c/sunday-table/chat/announcements?message=0922a235-86a7-4b9f-8b69-bbd81dc6b17d");
});

const staffReport = { ...reportFixture, communityId: first.id, communityName: "Sunday Table" };

it("shows staff the reports about only owners with the community, and resolves with staff outcomes", async () => {
  const posts: Array<RequestInit | undefined> = [];
  mockStaff(true, (path, options) => {
    if (path === "/api/staff/chat-reports") return Response.json({ items: [staffReport], nextCursor: null });
    if (path === "/api/staff/chat-reports/" + reportId + "/resolve") {
      posts.push(options);
      return Response.json({ ...staffReport, status: "resolved", version: 2, outcome: "community-suspended", resolvedAt: "2026-12-11T12:00:00.000Z" });
    }
    if (path === "/api/staff/chat-reports/" + reportId) return Response.json(staffReport);
    return Response.json({});
  });
  await visit("/staff/reports");
  expect(container.querySelector("h1")?.textContent).toBe("Staff Reports");
  expect(container.textContent).toContain("Staff can see reported messages only, and each view is logged.");
  expect(container.querySelector(".report-rows > li")?.textContent).toContain("Sunday Table");
  expect(container.querySelector(".report-rows a")?.getAttribute("href")).toBe("/staff/reports/" + reportId);
  await visitAnother("/staff/reports/" + reportId);
  expect(container.querySelector("main a.back-link")?.textContent).toBe("Back to Staff Reports");
  expect(container.textContent).toContain("Sunday Table");
  expect(container.querySelector("blockquote")?.textContent).toBe("Be kind or leave");
  expect(container.querySelector('a[href*="/c/"]')).toBeNull();
  expect(Array.from(container.querySelectorAll('input[name="outcome"]'), (input) => input.parentElement?.textContent?.trim())).toEqual(["No action needed", "Community suspended", "Account suspended"]);
  await interact(() => radio("Community suspended")?.click());
  await interact(() => button("Mark resolved")?.click());
  expect(postBody(posts[0])).toEqual({ outcome: "community-suspended", expectedVersion: 1 });
  expect(container.textContent).toContain("Community suspended");
});

it("gives people who are not staff the standard unavailable page without asking for reports", async () => {
  const fetcher = mockStaff(false);
  await visit("/staff/reports");
  expect(container.querySelector("main h1")?.textContent).toBe("This page is unavailable.");
  await visitAnother("/staff/reports/" + reportId);
  expect(container.querySelector("main h1")?.textContent).toBe("This page is unavailable.");
  expect(fetcher.mock.calls.some(([path]) => String(path).startsWith("/api/staff/chat-reports"))).toBe(false);
});

it("returns to report pages after sign-in, and only to well-formed ones", async () => {
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(null, { status: 401 }))));
  const destinations = [
    "/c/sunday-table/admin/reports", "/c/sunday-table/admin/reports/" + reportId, "/c/sunday-table/chat/reports/mine",
    "/staff/reports", "/staff/reports/" + reportId,
  ];
  for (const destination of destinations) {
    await visitAnother(destination);
    const signupLink = container.querySelector('a[href^="/sign-up"]');
    expect(new URL(signupLink?.getAttribute("href") ?? "", location.origin).searchParams.get("next")).toBe(destination);
  }
  for (const rejected of ["/c/sunday-table/admin/reports/not-an-id", "/staff/reports/not-an-id", "/staff/other"]) {
    await visitAnother(rejected);
    const signupLink = container.querySelector('a[href^="/sign-up"]');
    expect(new URL(signupLink?.getAttribute("href") ?? "", location.origin).searchParams.get("next")).toBeNull();
  }
});

const directReport = { ...reportFixture, feed: "direct" };
const sentDate = new Date(directReport.submittedAt).toLocaleDateString(undefined, { dateStyle: "medium" });

const directReportDetail = { ...directReport, liveMessage: null };

it("labels a direct-message report in My Reports and offers no link to the message", async () => {
  mockReports((path) => path === "/api/communities/" + first.id + "/chat/reports/mine" ? Response.json({ items: [
    { id: reportId, feed: "direct", messageId: reportedMessageId, submittedAt: "2026-12-10T10:00:00.000Z", expiresAt: "2027-01-09T10:00:00.000Z", status: "open" },
  ] }) : Response.json({}), member);
  await visit("/c/sunday-table/chat/reports/mine");
  const row = element(".report-rows > li", HTMLElement);
  expect(row.querySelector("strong")?.textContent).toBe("Direct message");
  expect(row.querySelector("a")).toBeNull();
  expect(row.textContent).not.toContain("View message in Chat");
  expect(row.querySelector(".chip")?.textContent).toBe("Open");
});

it("labels a direct-message report in the owner list and detail, with no live message and no removal outcome", async () => {
  mockReports((path) => {
    if (path === reportsBase) return Response.json({ items: [directReport], nextCursor: null });
    if (path === reportsBase + "/" + reportId) return Response.json(directReportDetail);
    return Response.json({});
  });
  await visit("/c/sunday-table/admin/reports");
  expect(element(".report-rows > li", HTMLElement).textContent).toContain("Direct message");
  expect(element(".report-rows > li", HTMLElement).textContent).not.toContain("Community Chat");
  await visitAnother("/c/sunday-table/admin/reports/" + reportId);
  const attribution = element(".report-review > section p.hint", HTMLParagraphElement);
  expect(attribution.textContent).toBe("Direct message");
  const sent = attribution.nextElementSibling?.querySelector("time");
  expect(sent?.dateTime).toBe(directReport.submittedAt);
  expect(sent?.parentElement?.textContent).toContain("Sent " + sentDate);
  expect(container.textContent).toContain("To act, go to Members & Invitations");
  expect(container.querySelector("blockquote")?.textContent).toBe("Be kind or leave");
  expect(container.querySelector('a[href*="message="]')).toBeNull();
  expect(container.textContent).not.toMatch(/View message in Chat|The message was removed|no longer available\./);
  expect(Array.from(container.querySelectorAll('input[name="outcome"]'), (input) => input.parentElement?.textContent?.trim())).toEqual(["No action needed", "Member access changed"]);
});

it("labels a direct-message report for staff", async () => {
  mockStaff(true, (path) => {
    if (path === "/api/staff/chat-reports") return Response.json({ items: [{ ...staffReport, feed: "direct" }], nextCursor: null });
    if (path === "/api/staff/chat-reports/" + reportId) return Response.json({ ...staffReport, feed: "direct" });
    return Response.json({});
  });
  await visit("/staff/reports");
  expect(element(".report-rows > li", HTMLElement).textContent).toContain("Sunday Table · Direct message");
  await visitAnother("/staff/reports/" + reportId);
  const attribution = element(".report-review > section p.hint", HTMLParagraphElement);
  expect(attribution.textContent).toBe("Sunday Table · Direct message");
  const sent = attribution.nextElementSibling?.querySelector("time");
  expect(sent?.dateTime).toBe(staffReport.submittedAt);
  expect(sent?.parentElement?.textContent).toContain("Sent " + sentDate);
  expect(container.querySelector('a[href*="/c/"]')).toBeNull();
});
