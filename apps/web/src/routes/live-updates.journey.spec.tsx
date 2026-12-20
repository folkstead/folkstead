import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActivityIdea } from "@folkstead/contracts/activity-idea";
import type { MeetupDetail, MeetupReplyPriority } from "@folkstead/contracts/meetup";
import type { QuickInvite, QuickInvites } from "@folkstead/contracts/quick-invite";
import type { CommunityActivityItem } from "#communities/contracts";
import { button, container, element, first, home, interact, mockApi, priorities, sharedTopic, submit, visit, write } from "../journey-harness";

/*
 * Pages that follow the community's one live stream: Home, Quick Invites, Activity Ideas, and Discussions. The stream names
 * only a topic, so each test changes what the server answers, wakes the topic, and looks at what the open page does.
 */

const base = "/api/communities/" + first.id;
const streams: FakeStream[] = [];
class FakeStream extends EventTarget {
  readyState = 1;
  constructor(readonly url: string) {
    super();
    streams.push(this);
  }
  close() { this.readyState = 2; }
}

beforeEach(() => {
  streams.length = 0;
  vi.stubGlobal("EventSource", FakeStream);
  vi.spyOn(Math, "random").mockReturnValue(0);
});

const communityStreams = () => streams.filter(({ url }) => new URL(url, "https://example.test").pathname === base + "/events");
const settle = (time = 320) => act(() => new Promise<void>((resolve) => { setTimeout(resolve, time); }));
/** Says a topic changed, and waits until the page has settled and read it. */
async function wake(topic: string) {
  await interact(() => communityStreams().at(-1)?.dispatchEvent(new MessageEvent("wakeup", { data: JSON.stringify({ topic }) })));
  await settle();
}

/** Answers each path with what `server` holds now. Anything unlisted is the community itself. */
function serve(server: Record<string, unknown>, write?: (path: string, options: RequestInit) => Response | undefined) {
  const reads: string[] = [];
  mockApi((path, options) => {
    if (options?.method && options.method !== "GET") return write?.(path, options) ?? Response.json({}, { status: 404 });
    reads.push(path);
    const answer = server[path];
    if (answer instanceof Response) return answer.clone();
    return answer === undefined ? Response.json(first) : Response.json(answer);
  });
  return reads;
}

const text = () => container.textContent ?? "";
const valueOf = (selector: string) => {
  const field = container.querySelector(selector);
  return field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field.value : undefined;
};
const showUpdate = async () => {
  await interact(() => element('button[aria-label="Refresh to see the update"]', HTMLButtonElement).click());
  await settle(0);
};

describe("Home", () => {
  const announcement: CommunityActivityItem = {
    kind: "announcement", key: "chat-a", createdAt: "2026-12-18T10:00:00.000Z", messageId: "6769c75d-9da3-4f0f-a15c-75913abe7fd2", authorName: "South", excerpt: "Garden day on Saturday",
  };
  const path = base + "/home";
  const invitation = {
    id: "085d1815-573f-44eb-b9b9-b2af49d5b83d", title: "Garden invitation", startAt: "2040-01-05T10:00:00Z",
    mode: "in-person", location: "Garden gate", durationMinutes: 60, organizerDisplayName: "Olive",
    proposalRevision: 1, ownRsvp: { answer: null, participationMode: null, declineReason: null, version: 0 },
  } satisfies MeetupReplyPriority;
  const replacement = { ...invitation, id: "803429c7-30c6-40e7-b6da-673283617f58", title: "A new invitation" };
  const detailPath = `${base}/meetups/${invitation.id}`;
  const answered: MeetupDetail = {
    ...invitation, description: "", meetingUrl: "", arrivalNote: "", planningZone: "UTC", status: "proposed", version: 1,
    counts: { yes: 1, maybe: 0, no: 0 }, attendees: [], awaitingReplyCount: null, declineReasons: null,
    ownRsvp: { answer: "yes", participationMode: "in-person", declineReason: null, version: 1 }, ownAttendanceShown: false,
    canEdit: false, canReschedule: false, canConfirm: false, canCancel: false, canRsvp: true, canJoin: false, feedback: null,
  };
  const invitations = (...entries: MeetupReplyPriority[]) => home({ ...priorities([]), needsReply: entries });
  const featureTitle = () => container.querySelector(".home-meetup-lead h3")?.textContent;

  it("defers replacing the first invitation while a hybrid reply sheet is open", async () => {
    const server: Record<string, unknown> = { [path]: invitations({ ...invitation, mode: "hybrid" }) };
    serve(server);
    await visit("/c/sunday-table/home");
    await interact(() => button("Yes")?.click());
    expect(container.querySelector("dialog[open]")).not.toBeNull();
    server[path] = invitations(replacement);
    await wake("home");
    expect(container.querySelector("dialog[open]")).not.toBeNull();
    expect(featureTitle()).toBe(invitation.title);
    await settle(550);
    await interact(() => element('dialog button[aria-label="Close"]', HTMLButtonElement).click());
    await settle();
    expect(container.querySelector("dialog[open]")).toBeNull();
    expect(featureTitle()).toBe(replacement.title);
  });

  it("holds an uncertain reply across a live replacement and shows the new invitation after retry succeeds", async () => {
    const server: Record<string, unknown> = { [path]: invitations(invitation), [detailPath]: answered };
    let sends = 0;
    serve(server, (url) => {
      if (url !== detailPath + "/rsvp") return undefined;
      if (++sends === 1) throw new TypeError("Connection lost");
      return Response.json({ id: invitation.id });
    });
    await visit("/c/sunday-table/home");
    await interact(() => button("Yes")?.click());
    expect(text()).toContain("Your reply may not have been saved.");
    server[path] = invitations(replacement);
    await wake("home");
    expect(featureTitle()).toBe(invitation.title);
    expect(text()).toContain("Your reply may not have been saved.");
    await interact(() => button("Try again")?.click());
    await settle();
    expect(sends).toBe(2);
    expect(featureTitle()).toBe(invitation.title);
    expect(text()).toContain("You’re going");
    expect(text()).toContain(replacement.title);
  });

  it.each(["denied", "closed", "refused"] as const)("reconciles a retained reply with a revised proposal and forgets it when the detail is %s", async (result) => {
    const server: Record<string, unknown> = { [path]: invitations(invitation), [detailPath]: answered };
    let refuse = false;
    serve(server, (url) => {
      if (url !== detailPath + "/rsvp") return undefined;
      return refuse ? Response.json({ code: "MEETUP_ACTION_UNAVAILABLE" }, { status: 409 }) : Response.json({ id: invitation.id });
    });
    await visit("/c/sunday-table/home");
    server[path] = invitations();
    await interact(() => button("Yes")?.click());
    await settle();
    expect(text()).toContain("You’re going");
    const revised = {
      ...invitation, title: "Revised garden invitation", startAt: "2040-01-06T10:00:00Z", proposalRevision: 2,
    };
    server[path] = invitations(revised, replacement);
    server[detailPath] = { ...answered, ...revised, version: 2 };
    await wake("home");
    expect(featureTitle()).toBe(revised.title);
    expect(text()).not.toContain("You’re going");
    expect(text()).toContain("Awaiting your reply");
    server[detailPath] = result === "denied" ? new Response(null, { status: 404 }) : { ...answered, ...revised, version: 3, canRsvp: false };
    if (result === "refused") {
      refuse = true;
      await settle(550);
      button("Yes")?.focus();
      await interact(() => button("Yes")?.click());
      await settle();
      expect(document.activeElement).toBe(container.querySelector("#community-home-next"));
    } else {
      await wake("home");
    }
    expect(featureTitle()).toBe(replacement.title);
    expect(text()).not.toContain(revised.title);
  });

  it("updates priorities, unread counts, and Recent Activity in place, without loading or asking about setup again", async () => {
    const server: Record<string, unknown> = { [path]: home() };
    const reads = serve(server);
    await visit("/c/sunday-table/home");
    await settle();
    expect(container.querySelector("#community-home-activity")).toBeNull();
    const heading = element("h1", HTMLHeadingElement);
    server[path] = home({ ...priorities([]), nextConfirmed: { id: sharedTopic.id, title: "Grove coffee", startAt: "2030-01-01T10:00:00Z" } }, { announcements: 1, community: 4 }, [announcement]);
    const before = reads.length;
    await wake("home");
    expect(text()).toContain("Grove coffee");
    expect(text()).toContain("South posted an announcement");
    expect(element("h1", HTMLHeadingElement)).toBe(heading);
    expect(reads.slice(before)).toEqual([path]);
    expect(communityStreams()).toHaveLength(1);
  });

  it("keeps what it shows when the update cannot be read, and ignores other topics", async () => {
    const server: Record<string, unknown> = { [path]: home(undefined, undefined, [announcement]) };
    const reads = serve(server);
    await visit("/c/sunday-table/home");
    await settle();
    const before = reads.length;
    await wake("discussions");
    expect(reads).toHaveLength(before);
    server[path] = new Response(null, { status: 503 });
    await wake("home");
    expect(reads).toHaveLength(before + 1);
    expect(text()).toContain("South posted an announcement");
    expect(text()).not.toContain("couldn’t refresh");
  });

  it("reads once more when a change arrives during a read, and never reads while its content is hidden", async () => {
    let answer = home();
    let held: PromiseWithResolvers<Response> | undefined;
    let reads = 0;
    mockApi((to) => {
      if (to !== path) return Response.json(first);
      reads += 1;
      return held?.promise ?? Response.json(answer);
    });
    await visit("/c/sunday-table/home");
    await settle();
    held = Promise.withResolvers<Response>();
    const slow = held;
    await wake("home");
    const during = reads;
    await wake("home");
    await wake("home");
    expect(reads).toBe(during);
    held = undefined;
    answer = home(undefined, undefined, [announcement]);
    await interact(() => slow.resolve(Response.json(home())));
    await settle(0);
    expect(reads).toBe(during + 1);
    expect(text()).toContain("South posted an announcement");

    await interact(() => window.dispatchEvent(new Event("blur")));
    expect(text()).not.toContain("South posted an announcement");
    await wake("home");
    expect(reads).toBe(during + 1);
    expect(text()).not.toContain("South posted an announcement");
  });
});

describe("Quick Invites", () => {
  const path = base + "/meetups/quick-invites";
  const inviteId = "0e7a4c1f-6a63-4f7e-9d0e-2b1d8a3c5f10";
  const soon = new Date(Math.floor(Date.now() / 60_000) * 60_000 + 3 * 3_600_000).toISOString();
  const mine: QuickInvite = {
    id: inviteId, title: "Coffee in an hour?", startAt: soon, mode: "in-person", place: "Corner cafe", address: "", status: "active", version: 1,
    organizer: { id: sharedTopic.id, displayName: first.membership.displayName }, isOrganizer: true, interested: false, interestCount: 0, roster: [],
  };
  const listed = (active: QuickInvite[], history: QuickInvites["history"] = []): QuickInvites => ({ active, history });

  it("follows the list while idle, and holds it while a cancellation is being confirmed", async () => {
    const server: Record<string, unknown> = { [path]: listed([mine]) };
    serve(server);
    await visit("/c/sunday-table/meetups/quick-invites");
    await settle();
    server[path] = listed([{ ...mine, interestCount: 1, roster: [{ id: sharedTopic.id, displayName: "Mae" }] }]);
    await wake("quick-invites");
    expect(text()).toContain("Mae");
    expect(text()).not.toContain("were updated");

    await interact(() => button("Cancel invite")?.click());
    server[path] = listed([{ ...mine, title: "Tea in an hour?", version: 2 }]);
    await wake("quick-invites");
    expect(text()).toContain("Cancel “Coffee in an hour?”?");
    expect(text()).toContain("These invites were updated.");
    await showUpdate();
    expect(text()).toContain("Cancel “Tea in an hour?”?");
    expect(text()).not.toContain("These invites were updated.");
  });

  it("says why a reply failed after the invite has left the list", async () => {
    const theirs = { ...mine, isOrganizer: false, roster: null, organizer: { id: sharedTopic.id, displayName: "Mae" } };
    const server: Record<string, unknown> = { [path]: listed([theirs]) };
    serve(server, () => {
      server[path] = listed([], [{ id: inviteId, title: mine.title, startAt: soon, status: "cancelled" }]);
      return Response.json({ code: "QUICK_INVITE_CLOSED" }, { status: 409 });
    });
    await visit("/c/sunday-table/meetups/quick-invites");
    await settle();
    await interact(() => button("I’m interested")?.click());
    await settle(0);
    expect(text()).toContain("No active invites");
    expect(text()).toContain("This invite is closed.");
  });

  it("follows an untouched edit form, and asks before it changes one with a draft", async () => {
    const one = `${path}/${inviteId}`;
    const server: Record<string, unknown> = { [one]: mine };
    const sent: unknown[] = [];
    serve(server, (_path, options) => {
      sent.push(typeof options.body === "string" ? JSON.parse(options.body) : undefined);
      return Response.json({ ...mine, version: 4 });
    });
    await visit(`/c/sunday-table/meetups/quick-invites/${inviteId}/edit`);
    await settle();
    server[one] = { ...mine, title: "Tea in an hour?", version: 2 };
    await wake("quick-invites");
    expect(valueOf("[name=title]")).toBe("Tea in an hour?");

    await interact(() => write("[name=title]", "My unsaved title"));
    // Interest does not change what the form edits.
    server[one] = { ...mine, title: "Tea in an hour?", version: 2, interestCount: 3 };
    await wake("quick-invites");
    expect(text()).not.toContain("This invite was updated.");
    server[one] = { ...mine, title: "Cake in an hour?", place: "Bakery", version: 3 };
    await wake("quick-invites");
    expect(text()).toContain("This invite was updated.");
    expect(valueOf("[name=title]")).toBe("My unsaved title");
    expect(valueOf("[name=place]")).toBe("Corner cafe");
    await showUpdate();
    expect(valueOf("[name=title]")).toBe("My unsaved title");
    expect(valueOf("[name=place]")).toBe("Bakery");
    expect(text()).toContain("Showing the latest invite with your unsaved changes.");
    await interact(submit);
    expect(sent).toEqual([expect.objectContaining({ title: "My unsaved title", place: "Bakery", expectedVersion: 3 })]);
  });
});

describe("Activity Ideas", () => {
  const path = base + "/activity-ideas";
  const idea: ActivityIdea = {
    id: "80e00c4e-ecd4-4cca-9348-debd9889221a", title: "Bike repair", description: "", authorName: "North", organizerName: null, hasOrganizer: false,
    expiresAt: "2040-01-01T00:00:00.000Z", state: "open", version: 1, interested: false, interestCount: 0, canClose: true, canOrganize: true, canConvert: false, meetupId: null,
  };

  it.each([["list", "/c/sunday-table/meetups/ideas", path], ["page", "/c/sunday-table/meetups/ideas/" + idea.id, path + "/" + idea.id]])(
    "follows the idea's %s while idle, and holds it while a close is being confirmed", async (kind, address, source) => {
      const answer = (value: ActivityIdea) => kind === "list" ? [value] : value;
      const server: Record<string, unknown> = { [source]: answer(idea) };
      serve(server);
      await visit(address);
      await settle();
      server[source] = answer({ ...idea, interestCount: 2 });
      await wake("activity-ideas");
      expect(text()).toContain("2 interested");

      await interact(() => button("Close idea")?.click());
      server[source] = answer({ ...idea, interestCount: 3, version: 2, organizerName: "Mae", hasOrganizer: true });
      await wake("activity-ideas");
      expect(text()).toContain("Close “Bike repair”?");
      expect(text()).toContain("2 interested");
      expect(text()).toContain(kind === "list" ? "These ideas were updated." : "This idea was updated.");
      await showUpdate();
      expect(text()).toContain("Mae offered to organize.");
      expect(text()).not.toContain("updated.");
    },
  );

  it("never touches an idea being written", async () => {
    const reads = serve({});
    await visit("/c/sunday-table/meetups/ideas/new");
    await settle();
    await interact(() => write("input[maxlength='120']", "Kite day"));
    const before = reads.length;
    await wake("activity-ideas");
    expect(valueOf("input[maxlength='120']")).toBe("Kite day");
    expect(reads).toHaveLength(before);
  });
});

describe("Discussions", () => {
  const path = base + "/threads";
  const topic = (id: string, title: string, replyCount = 0) => ({
    id, title, body: "Example body", authorDisplayName: "North", mentions: [], mentionsYou: false, photo: null, createdAt: "2026-12-12T00:00:00.000Z", replyCount, lastActivityAt: "2026-12-12T00:00:00.000Z",
  });
  const page = (...items: ReturnType<typeof topic>[]) => ({ items, nextCursor: null, photosEnabled: false });
  const reply = (id: string, body: string) => ({ id, body, authorDisplayName: "Mae", mentions: [], mentionsYou: false, photo: null, createdAt: "2026-12-13T00:00:00.000Z" });
  const newTopic = topic("80e00c4e-ecd4-4cca-9348-debd9889221a", "Seed library");
  const older = topic(sharedTopic.id, "Current topic");
  const replies = `${path}/${sharedTopic.id}/replies`;
  const firstReply = reply("0e7a4c1f-6a63-4f7e-9d0e-2b1d8a3c5f10", "First reply");
  const secondReply = reply("32fefb6c-9f10-4216-ad72-e182c2e36d02", "Second reply");

  it("follows the list while idle, and keeps a topic being written", async () => {
    const server: Record<string, unknown> = { [path]: page(older) };
    serve(server);
    await visit("/c/sunday-table/conversations");
    await settle();
    server[path] = page(newTopic, older);
    await wake("discussions");
    expect(text()).toContain("Seed library");

    await interact(() => write("input[name=title]", "My topic"));
    await interact(() => write("textarea[name=body]", "My words"));
    server[path] = page(topic(older.id, older.title, 1), newTopic);
    await wake("discussions");
    expect(text()).toContain("Discussions were updated.");
    expect(text()).not.toContain("1 reply");
    await showUpdate();
    expect(text()).toContain("1 reply");
    expect([valueOf("input[name=title]"), valueOf("textarea[name=body]")]).toEqual(["My topic", "My words"]);
    expect(document.activeElement?.id).toBe("recent-discussions");
  });

  it("follows a topic while idle, keeps a reply being written, and does not announce another topic's change", async () => {
    const detail = { ...sharedTopic, createdAt: "2026-12-12T00:00:00.000Z" };
    const server: Record<string, unknown> = { [`${path}/${sharedTopic.id}`]: detail, [replies]: { items: [], nextCursor: null } };
    serve(server);
    await visit("/c/sunday-table/conversations/" + sharedTopic.id);
    await settle();
    expect(text()).toContain("No replies yet.");
    server[replies] = { items: [firstReply], nextCursor: null };
    await wake("discussions");
    expect(text()).toContain("First reply");

    await interact(() => write("textarea[name=body]", "My reply"));
    await wake("discussions");
    expect(text()).not.toContain("This discussion was updated.");
    server[replies] = { items: [secondReply, firstReply], nextCursor: null };
    server[`${path}/${sharedTopic.id}`] = { ...detail, outcome: firstReply };
    await wake("discussions");
    expect(text()).toContain("This discussion was updated.");
    expect(text()).not.toContain("Second reply");
    await showUpdate();
    expect(text()).toContain("Second reply");
    expect(container.querySelector("#outcome-heading")).not.toBeNull();
    expect(valueOf("textarea[name=body]")).toBe("My reply");
    expect(document.activeElement?.id).toBe("replies-heading");
  });

  it("asks first when older replies are open, and keeps an outcome just saved", async () => {
    const detail = { ...sharedTopic, createdAt: "2026-12-12T00:00:00.000Z", canSetOutcome: true };
    const server: Record<string, unknown> = {
      [`${path}/${sharedTopic.id}`]: detail, [replies]: { items: [secondReply], nextCursor: secondReply.id },
      [`${replies}?cursor=${secondReply.id}`]: { items: [firstReply], nextCursor: null },
    };
    serve(server, () => Response.json({ ...detail, outcome: secondReply }));
    await visit("/c/sunday-table/conversations/" + sharedTopic.id);
    await settle();
    await interact(() => button("Load more replies")?.click());
    expect(text()).toContain("First reply");
    await interact(() => button("Mark as outcome")?.click());
    await settle(0);
    expect(container.querySelector("#outcome-heading")).not.toBeNull();
    expect(text()).toContain("First reply");
    server[`${path}/${sharedTopic.id}`] = { ...detail, outcome: secondReply };
    await wake("discussions");
    expect(text()).not.toContain("This discussion was updated.");
    server[replies] = { items: [reply(newTopic.id, "Third reply"), secondReply], nextCursor: secondReply.id };
    await wake("discussions");
    expect(text()).toContain("This discussion was updated.");
    expect(text()).toContain("First reply");
  });
});
