import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { chatMessageSchema } from "../../../../libs/contracts/src/chat.js";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { meetupDetailSchema, meetupWriteResultSchema } from "../../../../libs/contracts/src/meetup.js";
import { chatChange, chatFeedHead, chatMessage, meetup, meetupChangeNotice, meetupMutation, meetupRsvp } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";

// What a Meetup change tells Community Chat (attendance notices, shared cards, the live stream) happens in the Meetup
// change's own transaction: it all commits, or none of it does.

const people = ["owner", "alice", "bob", "carol"] as const;
type Person = (typeof people)[number];
const schedule = {
  title: "Garden walk", description: "Bring boots", localStart: "2040-01-15T15:00", planningZone: "America/New_York",
  utcOffsetMinutes: -300, durationMinutes: 60, mode: "in-person", location: "Old gate room",
};
// Every scenario registers and signs in several people, and password hashing is slow on a busy runner.
const heavy = { timeout: 30_000 };
const later = () => new Date(Date.now() + 11_000);

async function openScenario() {
  const app = await openTestApp();
  const cookies = new Map<Person, string>();
  for (const person of people) {
    const email = `meetup-chat-${person}@example.test`;
    await app.register(email);
    cookies.set(person, await app.signIn(email));
  }
  const cookie = (person: Person) => {
    const value = cookies.get(person);
    if (!value) throw new Error("Missing cookie " + person);
    return value;
  };
  const key = () => ({ "idempotency-key": randomUUID() });

  const created = await app.request("/api/communities", {
    cookie: cookie("owner"), headers: key(), json: { name: "Garden", purpose: "Talk together", guidelines: "Be kind", displayName: "Owner", theme: "grove" },
  });
  expect(created.status).toBe(201);
  const communityId = communitySchema.parse(await created.json()).id;
  for (const [person, displayName] of [["alice", "Alice"], ["bob", "Bob"], ["carol", "Carol"]] as const) {
    const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, `meetup-chat-${person}@example.test`)).get();
    if (!account) throw new Error("Missing account " + person);
    app.db.insert(membership).values({ id: randomUUID(), communityId, accountId: account.id, displayName, role: "member", createdAt: new Date() }).run();
  }

  const meetupUrl = `/api/communities/${communityId}/meetups`;
  const made = await app.request(meetupUrl, { cookie: cookie("owner"), headers: key(), json: schedule });
  expect(made.status).toBe(201);
  const meetupId = meetupWriteResultSchema.parse(await made.json()).id;
  const url = `${meetupUrl}/${meetupId}`;

  async function rsvp(person: Person, answer: "yes" | "no") {
    const current = meetupDetailSchema.parse(await (await app.request(url, { cookie: cookie(person) })).json());
    return app.request(url + "/rsvp", {
      method: "PUT", cookie: cookie(person), headers: key(),
      json: {
        proposalRevision: current.proposalRevision, expectedRsvpVersion: current.ownRsvp.version, answer,
        participationMode: answer === "no" ? null : "in-person", shareAttendance: answer === "yes", declineReason: null,
      },
    });
  }
  async function edit(changes: Partial<typeof schedule>) {
    const current = meetupDetailSchema.parse(await (await app.request(url, { cookie: cookie("owner") })).json());
    return app.request(url, { method: "PATCH", cookie: cookie("owner"), headers: key(), json: { ...schedule, ...changes, expectedVersion: current.version } });
  }
  async function cancel() {
    const current = meetupDetailSchema.parse(await (await app.request(url, { cookie: cookie("owner") })).json());
    return app.request(url + "/cancel", { cookie: cookie("owner"), headers: key(), json: { expectedVersion: current.version } });
  }

  // Alice's Yes is a published notice, Bob's Yes is still waiting out its delay, and the Meetup is shared as a card.
  const shared = await app.request(`/api/communities/${communityId}/chat/community/messages`, { cookie: cookie("owner"), headers: key(), json: { meetupId } });
  expect(shared.status).toBe(201);
  const cardId = chatMessageSchema.parse(await shared.json()).id;
  expect((await rsvp("alice", "yes")).status).toBe(200);
  expect(app.publishDueAttendance(later())).toBe(1);
  expect((await rsvp("bob", "yes")).status).toBe(200);

  const snapshot = () => ({
    changes: app.db.select().from(chatChange).orderBy(chatChange.cursor).all(),
    heads: app.db.select().from(chatFeedHead).all(),
    messages: app.db.select().from(chatMessage).orderBy(chatMessage.sequence).all(),
    meetups: app.db.select().from(meetup).all(),
    replies: app.db.select().from(meetupRsvp).orderBy(meetupRsvp.memberId).all(),
    changeNotices: app.db.select().from(meetupChangeNotice).all(),
    receipts: app.db.select().from(meetupMutation).all(),
  });
  const noticeRows = () => app.db.select().from(chatMessage).where(eq(chatMessage.noticeKind, "meetup-attendance")).all();
  const dueTimes = () => app.db.select({ due: meetupRsvp.chatNoticeDueAt }).from(meetupRsvp).orderBy(meetupRsvp.memberId).all().map(({ due }) => due);
  return { app, cookie, communityId, cardId, rsvp, edit, cancel, snapshot, noticeRows, dueTimes };
}

type Scenario = Awaited<ReturnType<typeof openScenario>>;

async function openWakeups({ app, cookie, communityId }: Scenario) {
  const stream = await app.request(`/api/communities/${communityId}/chat/community/events`, { cookie: cookie("owner") });
  expect(stream.status).toBe(200);
  const reader = stream.body?.getReader();
  if (!reader) throw new Error("Expected SSE response body");
  expect(new TextDecoder().decode((await reader.read()).value)).toContain("event: wakeup");
  return {
    next: async (waitMs: number) => new TextDecoder().decode((await Promise.race([
      reader.read(), new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error("No wakeup")), waitMs)),
    ])).value),
    close: () => reader.cancel(),
  };
}

function failInserts(app: TestApp, table: string) {
  app.db.run(sql.raw(`CREATE TRIGGER test_abort_${table} BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT, 'fixture failure'); END`));
  return () => app.db.run(sql.raw(`DROP TRIGGER test_abort_${table}`));
}

it("commits a rescheduled Meetup's notice withdrawal, pending due times, and card update together, in that order, and wakes Chat", heavy, async () => {
  const scenario = await openScenario();
  const { app, cardId, edit, snapshot, noticeRows, dueTimes } = scenario;
  try {
    const before = snapshot();
    const lastCursor = before.changes.at(-1)?.cursor ?? 0;
    expect(noticeRows().map(({ removedAt }) => removedAt)).toEqual([null]);
    expect(dueTimes().filter((due) => due !== null)).toHaveLength(1);
    const wakeups = await openWakeups(scenario);

    expect((await edit({ localStart: "2040-01-16T15:00" })).status).toBe(200);

    const [notice] = noticeRows();
    expect(notice).toMatchObject({ version: 2 });
    expect(notice?.removedAt).not.toBeNull();
    expect(dueTimes().every((due) => due === null)).toBe(true);
    expect(snapshot().meetups[0]).toMatchObject({ version: 2, proposalRevision: 2, status: "proposed" });
    // The notice removal is recorded before the shared card's update.
    const recorded = snapshot().changes.filter(({ cursor }) => cursor > lastCursor);
    expect(recorded.map(({ kind, messageId, messageVersion }) => [kind, messageId, messageVersion])).toEqual([
      ["removed", notice?.id, 2], ["meetup-updated", cardId, 1],
    ]);
    expect(recorded.map(({ cursor }) => cursor)).toEqual([lastCursor + 1, lastCursor + 2]);
    expect(await wakeups.next(2_000)).toContain("event: wakeup");
    await wakeups.close();
  } finally {
    await app.close();
  }
});

it("records a title-only edit on the shared card and the live notice without withdrawing anything", heavy, async () => {
  const { app, cardId, edit, snapshot, noticeRows, dueTimes } = await openScenario();
  try {
    const before = snapshot();
    const lastCursor = before.changes.at(-1)?.cursor ?? 0;
    const pending = dueTimes();
    expect((await edit({ title: "Late garden walk" })).status).toBe(200);
    const [notice] = noticeRows();
    expect(notice).toMatchObject({ version: 1, removedAt: null });
    expect(dueTimes()).toEqual(pending);
    expect(snapshot().meetups[0]).toMatchObject({ title: "Late garden walk", version: 2, proposalRevision: 1 });
    expect(snapshot().changes.filter(({ cursor }) => cursor > lastCursor).map(({ kind, messageId }) => [kind, messageId])).toEqual([
      ["meetup-updated", cardId], ["meetup-updated", notice?.id],
    ]);
  } finally {
    await app.close();
  }
});

it("leaves everything unchanged and wakes nobody when the receipt cannot be saved after leaving Yes", heavy, async () => {
  const scenario = await openScenario();
  const { app, rsvp, snapshot } = scenario;
  try {
    const before = snapshot();
    const wakeups = await openWakeups(scenario);
    const restore = failInserts(app, "meetup_mutation");
    try {
      // Alice's published notice would be withdrawn, and Bob's pending notice cancelled, before the receipt fails.
      expect((await rsvp("alice", "no")).status).toBe(500);
      expect((await rsvp("bob", "no")).status).toBe(500);
      // Carol's first Yes would record a due time.
      expect((await rsvp("carol", "yes")).status).toBe(500);
    } finally {
      restore();
    }
    expect(snapshot()).toEqual(before);
    await expect(wakeups.next(300)).rejects.toThrow("No wakeup");
    await wakeups.close();
  } finally {
    await app.close();
  }
});

it.each(["reschedule", "cancel"] as const)("leaves everything unchanged when the receipt cannot be saved after the Meetup is %sd", heavy, async (action) => {
  const scenario = await openScenario();
  const { app, edit, cancel, snapshot, noticeRows } = scenario;
  try {
    const before = snapshot();
    const wakeups = await openWakeups(scenario);
    const restore = failInserts(app, "meetup_mutation");
    try {
      expect((await (action === "cancel" ? cancel() : edit({ localStart: "2040-01-16T15:00" }))).status).toBe(500);
    } finally {
      restore();
    }
    expect(snapshot()).toEqual(before);
    expect(noticeRows().map(({ removedAt, version }) => [removedAt, version])).toEqual([[null, 1]]);
    await expect(wakeups.next(300)).rejects.toThrow("No wakeup");
    await wakeups.close();
    // The same change succeeds once the fault is gone.
    expect((await (action === "cancel" ? cancel() : edit({ localStart: "2040-01-16T15:00" }))).status).toBe(200);
  } finally {
    await app.close();
  }
});

it("leaves a title-only edit unchanged when Chat cannot record the card update", heavy, async () => {
  const { app, edit, snapshot } = await openScenario();
  try {
    const before = snapshot();
    const restore = failInserts(app, "chat_change");
    try {
      expect((await edit({ title: "Late garden walk" })).status).toBe(500);
    } finally {
      restore();
    }
    expect(snapshot()).toEqual(before);
    expect(snapshot().meetups[0]).toMatchObject({ title: "Garden walk", version: 1 });
  } finally {
    await app.close();
  }
});
