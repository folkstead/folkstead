import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { chatMessageSchema } from "#contracts/chat";
import { communitySchema } from "#contracts/community";
import { createMeetupSchema, meetupDetailSchema, meetupPageSchema, meetupSeriesEditPreviewSchema, meetupWriteResultSchema } from "#contracts/meetup";
import type { CreateMeetup, MeetupSeriesProposal } from "#contracts/meetup";
import { z } from "zod";
import { community, membership, user } from "#platform/api/schema";
import {
  chatMessageMeetup, meetup, meetupChangeNotice, meetupMutation, meetupRsvp, meetupSeries, meetupSeriesCancellation, meetupSeriesRule, pushJob,
  virtueCrewMeetup,
} from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

const day = 86_400_000;
const minute = 60_000;
const no = { proposalRevision: 1, expectedRsvpVersion: 0, answer: "no", participationMode: null };
const people = ["owner", "member", "outsider"] as const;
type Person = (typeof people)[number];
let app: TestApp;
let communityId: string;
let otherCommunityId: string;
const accounts = new Map<Person, { id: string; cookie: string }>();

function account(person: Person) {
  const found = accounts.get(person);
  if (!found) throw new Error("Missing synthetic account " + person);
  return found;
}

function send(person: Person, path: string, json: object, method = "POST", key = randomUUID()) {
  return app.request(path, { method, cookie: account(person).cookie, headers: { "idempotency-key": key }, json });
}

const meetupsPath = (id = communityId) => `/api/communities/${id}/meetups`;
const chatPath = (id = communityId) => `/api/communities/${id}/chat/community/messages`;
const startsOn = (days: number) => new Date(Math.trunc(Date.now() / minute) * minute + days * day);
const localTime = (at: Date) => at.toISOString().slice(0, 16);
const future = (seriesId: string, ordinal: number, startAt: Date, duration = 60) =>
  `series:${seriesId}:${ordinal}:${startAt.getTime()}:${duration}`;

function createSeries(firstStart = startsOn(1), endDate: string | null = null) {
  const key = randomUUID();
  const input = createMeetupSchema.parse({
    title: "Reading circle", description: "Bring a short story.", localStart: localTime(firstStart),
    planningZone: "UTC", utcOffsetMinutes: 0, durationMinutes: 60, mode: "in-person", location: "Library",
    arrivalNote: "Ring the bell.",
  });
  const write = seriesWrite(input, { frequency: "daily", endDate }, communityId, key);
  const first = write();
  const row = app.db.select().from(meetup).where(eq(meetup.id, first.id)).get();
  if (!row?.seriesId) throw new Error("Expected a saved first series date");
  const { seriesId } = row;
  const target = (ordinal: number) => future(seriesId, ordinal, new Date(firstStart.getTime() + ordinal * day));
  const dates = () => app.db.select().from(meetup).where(and(eq(meetup.communityId, communityId), eq(meetup.seriesId, seriesId)))
    .orderBy(meetup.seriesOrdinal).all();
  return { first, row, seriesId, target, dates, write, input, key };
}

function seriesWrite(
  input: CreateMeetup, repeat: Pick<MeetupSeriesProposal, "frequency" | "endDate" | "monthlyPosition">, scope = communityId, key = randomUUID(),
) {
  const accountId = account("owner").id;
  const service = app.meetups();
  const { revision } = service.seriesProposalPreview(accountId, scope, input, repeat);
  return () => app.meetups().createSeries(accountId, scope, key, input, repeat, revision);
}

const readDetail = async (id: string, person: Person = "owner") => {
  const response = await app.request(`${meetupsPath()}/${id}`, { cookie: account(person).cookie });
  expect(response.status).toBe(200);
  return meetupDetailSchema.parse(await response.json());
};

beforeAll(async () => {
  app = await openTestApp();
  for (const person of people) {
    const email = `series-${person}@example.test`;
    await app.register(email);
    const row = app.db.select({ id: user.id }).from(user).where(eq(user.email, email)).get();
    if (!row) throw new Error("Expected registered account");
    accounts.set(person, { id: row.id, cookie: await app.signIn(email) });
  }
  for (const name of ["Reading group", "Other reading group"]) {
    const created = await send("owner", "/api/communities", {
      name, purpose: "Read together", guidelines: "Be kind", displayName: "Organizer", theme: "grove",
    });
    expect(created.status).toBe(201);
    const { id } = communitySchema.parse(await created.json());
    app.db.insert(membership).values({
      id: randomUUID(), communityId: id, accountId: account("member").id, displayName: "Reader", role: "member", createdAt: new Date(),
    }).run();
    if (name === "Reading group") communityId = id;
    else otherCommunityId = id;
  }
});
afterAll(async () => app?.close());

it("groups crossed series dates before list limits and browses saved and projected dates without saving them", async () => {
  const { first, target, seriesId, dates } = createSeries(startsOn(14));
  const save = async (ordinal: number) => meetupWriteResultSchema.parse(await (await send(
    "member", `${meetupsPath()}/${target(ordinal)}/rsvp`, no, "PUT",
  )).json()).id;
  const crossed = await save(2);
  const older = await save(3);
  const newest = await save(4);
  for (const [id, days] of [[crossed, 10], [older, -3], [newest, -2]] as const) {
    app.db.update(meetup).set({ startAt: startsOn(days) }).where(eq(meetup.id, id)).run();
  }
  const get = (path: string, person: Person = "member") => app.request(path, { cookie: account(person).cookie });
  const upcoming = meetupPageSchema.parse(await (await get(meetupsPath())).json());
  expect(upcoming.items.map(({ id }) => id)).toContain(crossed);
  expect(upcoming.items.map(({ id }) => id)).not.toContain(first.id);
  expect(upcoming.needsReply.map(({ id }) => id)).not.toContain(first.id);
  const past = meetupPageSchema.parse(await (await get(meetupsPath() + "?view=past")).json());
  expect(past.items.map(({ id }) => id)).toEqual([newest]);

  const path = `${meetupsPath()}/series/${seriesId}`;
  const response = await get(path);
  expect(response.status).toBe(200);
  const { dates: browsed } = z.object({ dates: z.array(z.object({ id: z.string() })) }).parse(await response.json());
  expect(browsed.slice(0, 5).map(({ id }) => id)).toEqual([older, newest, crossed, first.id, target(1)]);
  expect((await get(path, "outsider")).status).toBe(404);
  expect((await get(`${meetupsPath(otherCommunityId)}/series/${seriesId}`)).status).toBe(404);
  expect((await get(`${meetupsPath()}/series/${randomUUID()}`)).status).toBe(404);
  expect(await readDetail(target(1), "member")).toMatchObject({ id: target(1), title: "Reading circle", canRsvp: true, canCancel: false });
  expect(await readDetail(older, "member")).toMatchObject({ ownRsvp: { answer: "no" } });
  expect(dates()).toHaveLength(4);
});

it("reviews following edits without saving projected dates and preserves fields outside the edit", async () => {
  const { first, target, dates, input } = createSeries(startsOn(90));
  const response = await send("member", `${meetupsPath()}/${target(2)}/rsvp`, no, "PUT");
  const saved = meetupWriteResultSchema.parse(await response.json()).id;
  app.db.update(meetup).set({ title: "Private book selection" }).where(eq(meetup.id, saved)).run();
  const draft = { scope: "future", edit: { ...input, description: "Bring two stories.", expectedVersion: 1 } };
  const path = `${meetupsPath()}/${first.id}`;
  const review = await send("owner", path + "/edit-preview", draft);
  expect(review.status).toBe(200);
  const { revision } = z.object({ revision: z.string() }).parse(await review.json());
  expect(dates()).toHaveLength(2);
  expect((await send("owner", path + "/series-edit", { ...draft, revision }, "PATCH")).status).toBe(200);
  expect(dates()).toEqual([
    expect.objectContaining({ title: "Reading circle", description: "Bring two stories." }),
    expect.objectContaining({ title: "Private book selection", description: "Bring two stories.", proposalRevision: 1 }),
  ]);
});

it("applies by ordinal, keeps crossed history, and cancels future saved dates after the new end", async () => {
  const { first, seriesId, target, dates, input } = createSeries(startsOn(110));
  const saved = async (ordinal: number) => meetupWriteResultSchema.parse(await (await send(
    "member", `${meetupsPath()}/${target(ordinal)}/rsvp`, no, "PUT",
  )).json()).id;
  const selected = await saved(1);
  const crossed = await saved(2);
  const elapsed = await saved(3);
  const cancelled = await saved(4);
  const last = await saved(6);
  const earlierStart = startsOn(119);
  const elapsedStart = startsOn(-2);
  app.db.update(meetup).set({ startAt: earlierStart }).where(eq(meetup.id, first.id)).run();
  app.db.update(meetup).set({ startAt: startsOn(109), location: "Annex", photosOpen: false }).where(eq(meetup.id, crossed)).run();
  app.db.update(meetup).set({ startAt: elapsedStart }).where(eq(meetup.id, elapsed)).run();
  app.db.update(meetup).set({ status: "cancelled" }).where(eq(meetup.id, cancelled)).run();
  app.db.insert(meetupSeriesCancellation).values({ communityId, seriesId, ordinal: 5 }).run();
  const path = `${meetupsPath()}/${selected}`;
  const start = new Date(startsOn(112).getTime() + 45 * minute);
  const draft = {
    scope: "future", edit: { ...input, localStart: localTime(start), durationMinutes: 75, expectedVersion: 1 },
    endDate: startsOn(114).toISOString().slice(0, 10),
  };
  const response = await send("owner", path + "/edit-preview", draft);
  expect(response.status).toBe(200);
  const preview = meetupSeriesEditPreviewSchema.parse(await response.json());
  expect(preview.dates.filter(({ saved }) => saved)).toEqual([
    expect.objectContaining({ ordinal: 2, overridden: ["time"], freshReplies: true, replyCount: 1,
      after: { startAt: new Date(start.getTime() + day).toISOString(), durationMinutes: 75 } }),
    expect.objectContaining({ ordinal: 1, freshReplies: true, replyCount: 1 }),
    expect.objectContaining({ ordinal: 6, after: null, saved: true, replyCount: 1 }),
  ]);
  expect((await send("owner", path + "/series-edit", { ...draft, revision: preview.revision }, "PATCH")).status).toBe(200);
  expect(dates().filter(({ seriesOrdinal }) => seriesOrdinal !== null && seriesOrdinal !== 5)).toMatchObject([
    { id: first.id, proposalRevision: 1, startAt: earlierStart },
    { id: selected, proposalRevision: 2, startAt: start, durationMinutes: 75 },
    { id: crossed, proposalRevision: 2, location: "Annex", photosOpen: false },
    { id: elapsed, proposalRevision: 1, startAt: elapsedStart },
    { id: cancelled, proposalRevision: 1, status: "cancelled" },
    { id: last, proposalRevision: 1, status: "cancelled" },
  ]);
  expect((await readDetail(crossed, "member")).ownRsvp.answer).toBeNull();
  expect((await readDetail(last, "member")).ownRsvp.answer).toBe("no");
  expect(app.db.select().from(meetupSeriesCancellation).where(eq(meetupSeriesCancellation.seriesId, seriesId)).all())
    .toEqual([{ communityId, seriesId, ordinal: 5 }]);
  const extend = { ...draft, edit: { ...draft.edit, expectedVersion: 2 }, endDate: null };
  const latest = meetupSeriesEditPreviewSchema.parse(await (await send("owner", path + "/edit-preview", extend)).json());
  expect(latest.dates.some(({ ordinal, before, after }) => ordinal === 7 && before === null && after !== null)).toBe(true);
  expect(latest.dates.some(({ ordinal }) => [4, 5, 6].includes(ordinal))).toBe(false);
  expect((await send("owner", path + "/series-edit", { ...extend, revision: latest.revision }, "PATCH")).status).toBe(200);
  expect(dates().filter(({ status }) => status === "cancelled").map(({ id }) => id)).toEqual([cancelled, last]);
});

it("carries a fitting Yes through single-date and following edits, one date at a time", async () => {
  const firstStart = startsOn(60);
  firstStart.setUTCHours(13, 0, 0, 0);
  const { first, target, dates, input } = createSeries(firstStart);
  const path = `${meetupsPath()}/${first.id}`;
  const weekday = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][firstStart.getUTCDay()];
  // The first date's afternoon fits. The second date's does not.
  expect((await send("member", "/api/account/usual-times", { slots: [{ day: weekday, part: "afternoon" }], timeZone: "UTC" }, "PUT")).status).toBe(200);
  const yes = { ...no, answer: "yes", participationMode: "in-person" };
  expect((await send("member", path + "/rsvp", yes, "PUT")).status).toBe(200);
  const second = meetupWriteResultSchema.parse(await (await send("member", `${meetupsPath()}/${target(1)}/rsvp`, yes, "PUT")).json()).id;
  const apply = async (scope: "one" | "future", startAt: Date) => {
    const draft = { scope, edit: { ...input, localStart: localTime(startAt), expectedVersion: (await readDetail(first.id)).version } };
    const preview = meetupSeriesEditPreviewSchema.parse(await (await send("owner", path + "/edit-preview", draft)).json());
    expect((await send("owner", path + "/series-edit", { ...draft, revision: preview.revision }, "PATCH")).status).toBe(200);
    return preview.dates;
  };

  expect(await apply("one", new Date(+firstStart + 60 * minute))).toMatchObject([{ ordinal: 0, freshReplies: true, yesMayCarry: true, replyCount: 1 }]);
  expect(await readDetail(first.id, "member")).toMatchObject({ proposalRevision: 2, ownRsvp: { answer: "yes", version: 1 } });
  expect(await readDetail(second, "member")).toMatchObject({ proposalRevision: 1, ownRsvp: { answer: "yes" } });

  // The review says a Yes may stand on either date without saying which one does.
  const following = await apply("future", new Date(+firstStart + 120 * minute));
  expect(following.filter(({ saved }) => saved)).toMatchObject([{ ordinal: 0, yesMayCarry: true }, { ordinal: 1, yesMayCarry: true }]);
  expect(following.filter(({ saved }) => !saved).some(({ yesMayCarry }) => yesMayCarry)).toBe(false);
  expect((await readDetail(first.id, "member")).ownRsvp.answer).toBe("yes");
  expect((await readDetail(second, "member")).ownRsvp.answer).toBeNull();

  // A new day asks everyone again.
  expect((await apply("one", new Date(+firstStart - day)))[0]).toMatchObject({ freshReplies: true, yesMayCarry: false });
  expect((await readDetail(first.id, "member")).ownRsvp.answer).toBeNull();
  expect(dates().find(({ id }) => id === first.id)).toMatchObject({ proposalRevision: 4, status: "proposed" });
});

it("rejects stale reply or date reviews and rolls back and retries a racing write once", async () => {
  const { first, seriesId, target, dates, input } = createSeries(startsOn(130));
  const later = meetupWriteResultSchema.parse(await (await send(
    "member", `${meetupsPath()}/${target(2)}/rsvp`, no, "PUT",
  )).json()).id;
  const path = `${meetupsPath()}/${first.id}`;
  const other = `${meetupsPath(otherCommunityId)}/${first.id}`;
  const draft = { scope: "future", edit: { ...input, title: "Rollback title", expectedVersion: 1 } };
  const otherDate = seriesWrite(input, { frequency: "daily", endDate: null }, otherCommunityId)();
  const readPreview = async () => {
    const response = await send("owner", path + "/edit-preview", draft);
    expect(response.status).toBe(200);
    return meetupSeriesEditPreviewSchema.parse(await response.json()).revision;
  };
  const apply = (revision: string, key = randomUUID()) => send("owner", path + "/series-edit", { ...draft, revision }, "PATCH", key);
  expect((await send("owner", other + "/edit-preview", draft)).status).toBe(404);
  expect((await send("member", path + "/edit-preview", draft)).status).toBe(409);
  let review = await readPreview();
  const key = randomUUID();
  expect((await send("owner", other + "/series-edit", { ...draft, revision: review }, "PATCH")).status).toBe(404);
  expect((await send("member", path + "/series-edit", { ...draft, revision: review }, "PATCH")).status).toBe(409);
  const reply = { ...no, answer: "maybe", participationMode: "in-person", expectedRsvpVersion: 1 };
  expect((await send("member", `${meetupsPath()}/${later}/rsvp`, reply, "PUT")).status).toBe(200);
  expect((await apply(review)).status).toBe(409);
  review = await readPreview();
  const { startAt } = await readDetail(later);
  const one = { ...draft.edit, title: "One date only", localStart: startAt.slice(0, 16) };
  expect((await send("owner", `${meetupsPath()}/${later}`, one, "PATCH")).status).toBe(200);
  expect((await apply(review)).status).toBe(409);
  review = await readPreview();
  const before = dates();
  const rules = () => app.db.select().from(meetupSeriesRule).where(eq(meetupSeriesRule.seriesId, seriesId)).all();
  const originalRules = rules();
  app.db.run(sql`CREATE TRIGGER test_series_edit_failure BEFORE UPDATE ON meetup
    WHEN NEW.title = 'Rollback title' AND OLD.series_ordinal = 2
    BEGIN SELECT RAISE(ABORT, 'Intentional series write failure'); END`);
  try {
    expect((await apply(review, key)).status).toBe(500);
    expect(dates()).toEqual(before);
    expect(rules()).toEqual(originalRules);
  } finally {
    app.db.run(sql`DROP TRIGGER test_series_edit_failure`);
  }
  const applied = await Promise.all([apply(review, key), apply(review, key), apply(review)]);
  expect(applied.map(({ status }) => status).sort()).toEqual([200, 200, 409]);
  expect(dates().map(({ title, version, proposalRevision }) => [title, version, proposalRevision]))
    .toEqual([["Rollback title", 2, 1], ["Rollback title", 3, 1]]);
  expect(app.db.select().from(meetup).where(eq(meetup.id, otherDate.id)).get())
    .toMatchObject({ communityId: otherCommunityId, title: input.title, version: 1, proposalRevision: 1 });
});

it("rejects collisions with projected and saved dates and applies a reviewed change from an unsaved date", async () => {
  const firstStart = startsOn(150);
  const { first, target, dates, input } = createSeries(firstStart);
  const path = meetupsPath();
  const draft = { scope: "one", edit: { ...input, localStart: localTime(new Date(+firstStart + 2 * day)), expectedVersion: 1 } };
  expect((await send("owner", `${path}/${first.id}/edit-preview`, draft)).status).toBe(409);
  const reply = await send("member", `${path}/${target(2)}/rsvp`, no, "PUT");
  expect(reply.status).toBe(200);
  expect((await send("owner", `${path}/${first.id}/edit-preview`, draft)).status).toBe(409);
  const projected = target(3);
  const url = `${path}/${projected}`;
  const one = { ...draft, edit: { ...draft.edit, localStart: localTime(new Date(+firstStart + 3 * day)), title: "Guest speaker" } };
  const response = await send("owner", url + "/edit-preview", one);
  expect(response.status).toBe(200);
  const { revision } = meetupSeriesEditPreviewSchema.parse(await response.json());
  expect(dates()).toHaveLength(2);
  const key = randomUUID();
  const result = await send("owner", url + "/series-edit", { ...one, revision }, "PATCH", key);
  expect(result.status).toBe(200);
  const { id } = meetupWriteResultSchema.parse(await result.json());
  expect(await (await send("owner", url + "/series-edit", { ...one, revision }, "PATCH", key)).json()).toEqual({ id });
  expect(dates().map(({ title, seriesOrdinal }) => [title, seriesOrdinal])).toEqual([
    ["Reading circle", 0], ["Reading circle", 2], ["Guest speaker", 3],
  ]);
  expect((await readDetail(target(4))).title).toBe("Reading circle");
});

it("finds a projected collision when the edited dates move beyond the browse window", async () => {
  const firstStart = new Date(startsOn(180).getTime() + 19 * minute);
  const { target, input } = createSeries(firstStart);
  const selected = target(1);
  const newStart = new Date(firstStart.getTime() + 75 * day);
  const collisionStart = new Date(newStart.getTime() + day);
  const earlierDate = new Date(collisionStart.getTime() - 7 * day);
  seriesWrite({
    ...input, title: "Weekly walk", localStart: localTime(earlierDate),
  }, { frequency: "weekly", endDate: null })();
  const path = `${meetupsPath()}/${selected}/edit-preview`;
  const response = await send("owner", path, {
    scope: "future", edit: { ...input, localStart: localTime(newStart), expectedVersion: 1 },
  });
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ code: "MEETUP_SERIES_COLLISION" });
});

it("materializes a monthly ordinal once and moves following saved dates by calendar position", async () => {
  const { first, seriesId, dates, input } = createSeries(new Date("2030-01-17T18:00Z"));
  // Seed an internal rule without permitting monthly proposals.
  const scope = eq(meetupSeriesRule.seriesId, seriesId);
  app.db.update(meetupSeriesRule).set({ frequency: "monthly", monthlyWeekday: 4, monthlyPosition: 3 }).where(scope).run();
  const original = app.db.select().from(meetupSeriesRule).where(scope).get();
  if (!original) throw new Error("Missing monthly rule");
  // A previous duration edit split the rule, but did not change the pattern.
  app.db.insert(meetupSeriesRule).values({ ...original, fromOrdinal: 1, localStart: "2030-02-21T18:00", durationMinutes: 45 }).run();
  const projected = future(seriesId, 1, new Date("2030-02-21T18:00Z"), 45);
  const path = meetupsPath() + "/" + projected;
  const [reply, confirmation] = await Promise.all([
    send("member", path + "/rsvp", no, "PUT"),
    send("owner", path + "/confirm", { expectedVersion: 1 }),
  ]);
  expect([reply.status, confirmation.status]).toEqual([200, 200]);
  const { id } = meetupWriteResultSchema.parse(await reply.json());
  expect(await confirmation.json()).toEqual({ id });
  expect(dates().map(({ seriesOrdinal }) => seriesOrdinal)).toEqual([0, 1]);

  const draft = { scope: "future", edit: { ...input, localStart: "2030-01-31T18:00", expectedVersion: 1 } } as const;
  const owner = account("owner").id;
  const review = app.meetups().seriesEditPreview(owner, communityId, first.id, draft);
  expect(review.dates.map(({ after }) => after?.startAt)).toEqual(["2030-01-31T18:00:00.000Z", "2030-02-28T18:00:00.000Z"]);
  app.meetups().change(owner, communityId, first.id, randomUUID(), {
    action: "series-edit", input: { ...draft, revision: review.revision },
  });
  expect(dates()).toMatchObject([{ id: first.id }, { id, startAt: new Date("2030-02-28T18:00Z"), durationMinutes: 45 }]);
  expect(app.db.select().from(meetupSeriesRule).where(scope).all()).toMatchObject([
    { monthlyPosition: -1, monthlyWeekday: 4 }, { monthlyPosition: -1, monthlyWeekday: 4 },
  ]);
});

it("shows generated clock-gap adjustments and keeps later occurrences at the requested wall time", () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date("2027-03-06T12:00:00Z"));
    const input = createMeetupSchema.parse({
      title: "Clock change book club", localStart: "2027-03-07T02:00", planningZone: "America/New_York",
      utcOffsetMinutes: -300, durationMinutes: 60, mode: "in-person", location: "Library",
    });
    const first = seriesWrite(input, {
      frequency: "weekly", endDate: "2027-03-21",
    })();
    const draft = { scope: "future", edit: { ...input, localStart: "2027-03-07T02:30", expectedVersion: 1 } } as const;
    const accountId = account("owner").id;
    const review = app.meetups().seriesEditPreview(accountId, communityId, first.id, draft);
    expect(review.dates.map(({ after, adjusted }) => [after?.startAt, after?.durationMinutes, adjusted])).toEqual([
      ["2027-03-07T07:30:00.000Z", 60, false],
      ["2027-03-14T07:30:00.000Z", 60, true],
      ["2027-03-21T06:30:00.000Z", 60, false],
    ]);
    expect(app.meetups().change(accountId, communityId, first.id, randomUUID(), {
      action: "series-edit", input: { ...draft, revision: review.revision },
    })).toEqual(first);
  } finally {
    vi.useRealTimers();
  }
});

it("reviews and stops future cancellations by ordinal, preserving crossed history and rejecting stale concurrent changes", async () => {
  const { first, target, seriesId, dates } = createSeries(startsOn(12));
  const save = async (ordinal: number) => meetupWriteResultSchema.parse(await (await send(
    "member", `${meetupsPath()}/${target(ordinal)}/rsvp`, no, "PUT",
  )).json()).id;
  const anchor = await save(1);
  const later = await save(2);
  const elapsed = await save(3);
  for (const [id, days] of [[first.id, 19], [later, 11], [elapsed, -1]] as const) {
    app.db.update(meetup).set({ startAt: startsOn(days) }).where(eq(meetup.id, id)).run();
  }
  const previewPath = `${meetupsPath()}/${anchor}/cancel-preview`;
  const getPreview = (person: Person) => app.request(previewPath, { cookie: account(person).cookie });
  const readPreview = async () => {
    const response = await getPreview("owner");
    expect(response.status).toBe(200);
    return z.object({ revision: z.string(), dates: z.array(z.object({ id: z.string() })) }).parse(await response.json());
  };
  expect((await getPreview("member")).status).toBe(409);
  const preview = await readPreview();
  expect(preview.dates.slice(0, 2).map(({ id }) => id)).toEqual([later, anchor]);
  expect(preview.dates.map(({ id }) => id)).not.toContain(first.id);
  const cancel = (revision: string, key = randomUUID(), person: Person = "owner") => send(person,
    `${meetupsPath()}/${anchor}/cancel`, { scope: "future", expectedVersion: 1, revision }, "POST", key);
  expect((await cancel(preview.revision, randomUUID(), "member")).status).toBe(409);
  expect((await send("member", `${meetupsPath()}/${later}/rsvp`, { ...no, expectedRsvpVersion: 1, answer: "maybe", participationMode: "in-person" }, "PUT")).status).toBe(200);
  expect((await cancel(preview.revision)).status).toBe(409);
  const latest = await readPreview();
  const key = randomUUID();
  const results = await Promise.all([cancel(latest.revision, key), cancel(latest.revision, key), cancel(latest.revision)]);
  expect(results.map(({ status }) => status).sort()).toEqual([200, 200, 409]);
  expect(app.db.select().from(meetupSeries).where(eq(meetupSeries.id, seriesId)).get()?.stopBeforeOrdinal).toBe(1);
  expect(dates().map(({ id, status }) => [id, status])).toEqual([
    [first.id, "proposed"], [anchor, "cancelled"], [later, "cancelled"], [elapsed, "proposed"],
  ]);
  expect(await readDetail(later, "member")).toMatchObject({ id: later, status: "cancelled", ownRsvp: { answer: "maybe" } });
  expect((await send("member", `${meetupsPath()}/${target(4)}/rsvp`, no, "PUT")).status).toBe(409);
  await app.restart();
  expect(dates()).toHaveLength(4);
});

it("paginates grouped history without letting one series push ordinary meetups to another page", async () => {
  const { row, seriesId } = createSeries(startsOn(18));
  const latest = randomUUID();
  const ordinary: string[] = Array.from({ length: 21 }, () => randomUUID());
  const siblings: string[] = Array.from({ length: 21 }, () => randomUUID());
  app.db.insert(meetup).values([
    { ...row, id: latest, createOperationKey: latest, startAt: startsOn(-8), seriesOrdinal: 1 },
    ...siblings.map((id, index) => ({ ...row, id, createOperationKey: id, startAt: startsOn(-9 - index), seriesOrdinal: 2 + index })),
    ...ordinary.map((id, index) => ({ ...row, id, createOperationKey: id, startAt: startsOn(-30 - index), seriesId: null, seriesOrdinal: null })),
  ]).run();
  const get = async (cursor?: string) => meetupPageSchema.parse(await (await app.request(
    meetupsPath() + "?view=past" + (cursor ? `&cursor=${cursor}` : ""), { cookie: account("member").cookie },
  )).json());
  let cursor: string | undefined;
  const seen: string[] = [];
  for (let index = 0; index < 4; index++) {
    const page = await get(cursor);
    seen.push(...page.items.map(({ id }) => id));
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  expect(seen.filter((id) => ordinary.includes(id) || id === latest)).toEqual([latest, ...ordinary]);
  expect(seen.some((id) => siblings.includes(id))).toBe(false);
  expect(seen.slice(0, 20).some((id) => ordinary.includes(id))).toBe(true);
  expect(app.db.select().from(meetup).where(eq(meetup.seriesId, seriesId)).all()).toHaveLength(23);
});

it("saves the initial date once and commits racing first replies, shares and management to the same UUID", async () => {
  const { first, row, dates, target, write, input, key } = createSeries();
  expect(write()).toEqual(first);
  expect(seriesWrite(input, { frequency: "weekly", endDate: null }, communityId, key))
    .toThrow("Conflict");
  expect(dates()).toEqual([row]);
  expect(row).toMatchObject({ seriesOrdinal: 0, proposalRevision: 1, version: 1 });
  expect((await readDetail(first.id)).ownRsvp.answer).toBeNull();
  const projected = target(3);
  const rsvpKey = randomUUID();
  const shareKey = randomUUID();
  const confirmKey = randomUUID();
  const rsvp = () => send("member", `${meetupsPath()}/${projected}/rsvp`, no, "PUT", rsvpKey);
  const share = () => send("member", chatPath(), { meetupId: projected }, "POST", shareKey);
  const confirm = () => send("owner", `${meetupsPath()}/${projected}/confirm`, { expectedVersion: 1 }, "POST", confirmKey);
  const [savedReply, savedCard, savedConfirmation] = await Promise.all([rsvp(), share(), confirm()]);
  expect([savedReply.status, savedCard.status, savedConfirmation.status]).toEqual([200, 201, 200]);
  const { id } = meetupWriteResultSchema.parse(await savedReply.json());
  const card = chatMessageSchema.parse(await savedCard.json());
  expect(card.meetup).toMatchObject({ id, available: true });
  expect(await savedConfirmation.json()).toEqual({ id });
  expect(dates().map((date) => date.seriesOrdinal)).toEqual([0, 3]);
  expect(await readDetail(id, "member")).toMatchObject({
    status: "confirmed", version: 2, proposalRevision: 1, ownRsvp: { answer: "no", version: 1 },
  });
  expect(app.db.select().from(meetupMutation).where(eq(meetupMutation.meetupId, id)).all()).toHaveLength(2);

  await app.restart();
  expect(await (await rsvp()).json()).toEqual({ id });
  expect(await (await confirm()).json()).toEqual({ id });
  expect(chatMessageSchema.parse(await (await share()).json()).id).toBe(card.id);
  expect(dates().map((date) => date.id)).toEqual([first.id, id]);
  expect((await send("member", `${meetupsPath()}/${projected}/rsvp`, { ...no, answer: "maybe" }, "PUT", rsvpKey)).status).toBe(409);
});

it("rolls back projected saves when authorization, a reviewed date or a downstream Chat write fails", async () => {
  const { dates, row, target } = createSeries();
  const projected = target(2);
  expect((await send("outsider", chatPath(), { meetupId: projected })).status).toBe(404);
  expect((await send("member", chatPath(otherCommunityId), { meetupId: projected })).status).toBe(404);
  expect((await send("member", `${meetupsPath(otherCommunityId)}/${projected}/rsvp`, no, "PUT")).status).toBe(404);
  expect((await send("member", `${meetupsPath()}/${projected}/confirm`, { expectedVersion: 1 })).status).toBe(409);
  expect((await send("member", `${meetupsPath()}/${projected}/rsvp`, { ...no, proposalRevision: 2 }, "PUT")).status).toBe(409);
  expect((await send("member", chatPath(), { meetupId: projected, quoteMessageId: randomUUID() })).status).toBe(404);
  expect((await send("member", chatPath(), { meetupId: projected, meetupPhotoId: randomUUID() })).status).toBe(400);
  expect((await send("member", chatPath(), { meetupPhotoId: projected })).status).toBe(400);
  const mismatched = projected.slice(0, -2) + "45";
  expect((await send("member", chatPath(), { meetupId: mismatched })).status).toBe(409);

  const features = app.db.select({ switches: community.featureSwitches }).from(community).where(eq(community.id, communityId)).get();
  if (!features) throw new Error("Expected community features");
  try {
    app.db.update(community).set({ featureSwitches: JSON.stringify({ meetups: "off" }) }).where(eq(community.id, communityId)).run();
    expect((await send("member", chatPath(), { meetupId: projected })).status).toBe(404);
  } finally {
    app.db.update(community).set({ featureSwitches: features.switches }).where(eq(community.id, communityId)).run();
  }
  expect(dates()).toEqual([row]);
});

it("keeps cancellation and first actions consistent and rejects projected dates once they start", async () => {
  const firstStart = startsOn(1);
  const { first, target, dates } = createSeries(firstStart);
  const projected = target(1);
  const cancellation = () => send("owner", `${meetupsPath()}/${projected}/cancel`, { expectedVersion: 1 });
  const rsvp = () => send("member", `${meetupsPath()}/${projected}/rsvp`, no, "PUT");
  const [ended, reply] = await Promise.all([cancellation(), rsvp()]);
  expect(ended.status).toBe(200);
  const { id } = meetupWriteResultSchema.parse(await ended.json());
  expect([200, 409]).toContain(reply.status);
  if (reply.status === 200) expect(await reply.json()).toEqual({ id });
  expect(await readDetail(id)).toMatchObject({ status: "cancelled", version: 2 });
  expect((await send("member", chatPath(), { meetupId: projected })).status).toBe(409);
  expect((await rsvp()).status).toBe(409);

  const next = target(2);
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(firstStart.getTime() + 2 * day);
    expect((await send("member", `${meetupsPath()}/${next}/rsvp`, no, "PUT")).status).toBe(409);
    expect((await send("member", chatPath(), { meetupId: next })).status).toBe(409);
  } finally {
    vi.useRealTimers();
  }
  expect(dates().map(({ seriesOrdinal }) => seriesOrdinal)).toEqual([0, 1]);
  const later = await send("member", `${meetupsPath()}/${target(4)}/rsvp`, no, "PUT");
  expect(later.status).toBe(200);
  expect((await send("owner", `${meetupsPath()}/${first.id}/cancel`, { expectedVersion: 1 })).status).toBe(200);
  expect(dates().map(({ seriesOrdinal, status }) => [seriesOrdinal, status])).toEqual([
    [0, "cancelled"], [1, "cancelled"], [2, "proposed"], [4, "proposed"],
  ]);
});

it("on restart skips elapsed and reserved ordinals while keeping historical cards and replies intact", async () => {
  const { row, first, dates, seriesId } = createSeries();
  const url = `${meetupsPath()}/${first.id}`;
  expect((await send("member", url + "/rsvp", no, "PUT")).status).toBe(200);
  const share = await send("member", chatPath(), { meetupId: first.id });
  expect(share.status).toBe(201);
  const message = chatMessageSchema.parse(await share.json());
  const historyStarts = startsOn(-4);
  app.db.update(meetup).set({ startAt: historyStarts, title: "Historic title", version: 7 }).where(eq(meetup.id, row.id)).run();
  app.db.update(meetupSeriesRule).set({ localStart: localTime(historyStarts) }).where(eq(meetupSeriesRule.seriesId, seriesId)).run();
  app.db.insert(meetupSeriesCancellation).values({ communityId, seriesId, ordinal: 4 }).run();
  const inheritedLink = { communityId, sourceId: 107, meetupId: first.id };
  app.db.insert(virtueCrewMeetup).values(inheritedLink).run();
  const historicalRsvp = app.db.select().from(meetupRsvp).where(eq(meetupRsvp.meetupId, first.id)).all();
  const shares = app.db.select().from(chatMessageMeetup).where(eq(chatMessageMeetup.messageId, message.id)).all();
  const beforeNotices = app.db.select().from(meetupChangeNotice).all();
  const beforePush = app.db.select().from(pushJob).all();

  await app.restart();
  const expected = [[0, "Historic title"], [5, "Reading circle"]];
  expect(dates().map(({ seriesOrdinal, title }) => [seriesOrdinal, title])).toEqual(expected);
  expect(dates()[1]).toMatchObject({ proposalRevision: 1, version: 1, status: "proposed", arrivalNote: "Ring the bell." });
  expect(await readDetail(first.id, "member")).toMatchObject({
    title: "Historic title", version: 7, ownRsvp: { version: 1, answer: "no" },
  });
  expect(app.db.select().from(meetupRsvp).where(eq(meetupRsvp.meetupId, first.id)).all()).toEqual(historicalRsvp);
  expect(app.db.select().from(chatMessageMeetup).where(eq(chatMessageMeetup.messageId, message.id)).all()).toEqual(shares);
  expect(app.db.select().from(virtueCrewMeetup).where(eq(virtueCrewMeetup.meetupId, first.id)).get()).toEqual({
    ...inheritedLink, seriesAdjusted: null,
  });
  expect(app.db.select().from(meetupChangeNotice).all()).toEqual(beforeNotices);
  expect(app.db.select().from(pushJob).all()).toEqual(beforePush);
  await app.restart();
  expect(dates().map(({ seriesOrdinal, title }) => [seriesOrdinal, title])).toEqual(expected);
});

it("skips organizers who are no longer active and resumes only within each schedule's end and stop", async () => {
  const { row, dates, seriesId, target } = createSeries();
  const stopped = createSeries();
  const lastDate = startsOn(1);
  const expires = createSeries(lastDate, lastDate.toISOString().slice(0, 10));
  const scoped = and(eq(membership.communityId, communityId), eq(membership.id, row.organizerId));
  try {
    app.db.update(membership).set({ status: "suspended" }).where(scoped).run();
    expect((await send("member", chatPath(), { meetupId: target(1) })).status).toBe(404);
    // Simulate saved dates that ended during downtime. The scope and ordinary UUID are retained.
    app.db.update(meetup).set({ startAt: startsOn(-1) }).where(sql`${meetup.seriesId} in (${seriesId}, ${stopped.seriesId}, ${expires.seriesId})`).run();
    app.db.update(meetupSeries).set({ stopBeforeOrdinal: 1 }).where(eq(meetupSeries.id, stopped.seriesId)).run();
    await app.restart();
    expect(dates()).toHaveLength(1);
  } finally {
    app.db.update(membership).set({ status: "active" }).where(scoped).run();
  }
  await app.restart();
  expect(dates().map(({ seriesOrdinal }) => seriesOrdinal)).toEqual([0, 1]);
  expect(stopped.dates()).toHaveLength(1);
  expect(expires.dates()).toHaveLength(1);
});

it("reviews a scoped standing schedule and creates just its first date on concurrent retries", async () => {
  const input = {
    title: "Sunday stargazing", localStart: "2030-03-03T02:30", planningZone: "America/Los_Angeles",
    utcOffsetMinutes: -480, durationMinutes: 60, mode: "in-person", location: "Library",
    frequency: "weekly", endDate: "2030-03-17",
  };
  const path = meetupsPath() + "/series";
  const previewPath = path + "/preview";
  const previewSchema = z.object({
    revision: z.string(), dates: z.array(z.object({ startAt: z.string(), clockChange: z.string().nullable() })),
  });
  const response = await send("owner", previewPath, input);
  expect(response.status).toBe(200);
  const { revision, dates } = previewSchema.parse(await response.json());
  expect(dates).toEqual([
    { startAt: "2030-03-03T10:30:00.000Z", clockChange: null },
    { startAt: "2030-03-10T10:30:00.000Z", clockChange: "adjusted" },
    { startAt: "2030-03-17T09:30:00.000Z", clockChange: null },
  ]);
  const skippedFirst = await send("owner", previewPath, { ...input, localStart: "2030-03-10T02:30" });
  expect(skippedFirst.status).toBe(400);
  expect((await send("owner", previewPath, { ...input, frequency: "monthly" })).status).toBe(400);
  expect((await send("owner", path, { ...input, frequency: "monthly", revision })).status).toBe(400);
  const fold = await send("owner", previewPath, {
    ...input, localStart: "2030-11-03T01:30", utcOffsetMinutes: -480, endDate: "2030-11-03",
  });
  expect(fold.status).toBe(200);
  expect(previewSchema.parse(await fold.json()).dates).toEqual([{ startAt: "2030-11-03T09:30:00.000Z", clockChange: "later" }]);
  const generatedFold = await send("owner", previewPath, {
    ...input, localStart: "2030-10-27T01:30", utcOffsetMinutes: -420, endDate: "2030-11-03",
  });
  expect(generatedFold.status).toBe(200);
  expect(previewSchema.parse(await generatedFold.json()).dates[1]).toEqual({ startAt: "2030-11-03T08:30:00.000Z", clockChange: "earlier" });
  for (const endDate of ["2030-02-30", "2030-03-02", ""]) {
    const invalid = await send("owner", previewPath, { ...input, endDate });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ fieldErrors: { endDate: [expect.any(String)] } });
  }
  for (const [person, url, payload] of [
    ["outsider", previewPath, input],
    ["outsider", path, { ...input, revision }],
  ] as const) {
    expect((await send(person, url, payload)).status).toBe(404);
  }
  for (const [person, url, payload] of [
    ["owner", path, { ...input, title: "Changed draft", revision }],
    ["member", path, { ...input, revision }],
    ["owner", meetupsPath(otherCommunityId) + "/series", { ...input, revision }],
  ] as const) {
    expect((await send(person, url, payload)).status).toBe(409);
  }
  expect(app.db.select().from(meetup).where(eq(meetup.title, input.title)).all()).toEqual([]);

  const key = randomUUID();
  const write = () => send("owner", path, { ...input, revision }, "POST", key);
  const results = await Promise.all([write(), write()]);
  expect(results.map(({ status }) => status)).toEqual([201, 201]);
  const ids = await Promise.all(results.map(async (result) => meetupWriteResultSchema.parse(await result.json()).id));
  expect(ids[0]).toBe(ids[1]);
  const rows = app.db.select().from(meetup).where(eq(meetup.title, input.title)).all();
  expect(rows).toMatchObject([{ id: ids[0], seriesOrdinal: 0, status: "proposed" }]);
  const seriesId = rows[0]?.seriesId;
  if (!seriesId) throw new Error("Expected the first date to belong to a series");
  expect(app.db.select().from(meetupSeriesRule).where(eq(meetupSeriesRule.seriesId, seriesId)).all())
    .toMatchObject([{ fromOrdinal: 0, frequency: "weekly", endDate: input.endDate }]);
  expect((await send("owner", path, { ...input, frequency: "daily", revision }, "POST", key)).status).toBe(409);
  const browse = await app.request(path + "/" + seriesId, { cookie: account("member").cookie });
  const browsed = z.object({ dates: z.array(z.object({ startAt: z.string() })) }).parse(await browse.json()).dates;
  expect(browsed.map(({ startAt }) => startAt)).toEqual(dates.map(({ startAt }) => startAt));
});

it("reviews and saves a monthly rule that matches the first date and keeps it on retries", async () => {
  const input = {
    title: "Monthly potluck", localStart: "2030-01-17T18:00", planningZone: "UTC", utcOffsetMinutes: 0,
    durationMinutes: 60, mode: "in-person", location: "Hall", frequency: "monthly", monthlyPosition: 3, endDate: null,
  };
  const path = meetupsPath() + "/series";
  const preview = await send("owner", path + "/preview", input);
  expect(preview.status).toBe(200);
  const { revision, dates } = z.object({ revision: z.string(), dates: z.array(z.object({ startAt: z.string() })) })
    .parse(await preview.json());
  expect(dates.map(({ startAt }) => startAt)).toEqual(["2030-01-17T18:00:00.000Z", "2030-02-21T18:00:00.000Z"]);
  for (const bad of [{ monthlyPosition: 2 }, { monthlyPosition: -1 }, { monthlyPosition: undefined }, { frequency: "weekly" }, { frequency: "daily" }]) {
    const invalid = await send("owner", path + "/preview", { ...input, ...bad });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ fieldErrors: { monthlyPosition: [expect.any(String)] } });
    expect((await send("owner", path, { ...input, ...bad, revision })).status).toBe(400);
  }
  expect((await send("owner", path, { ...input, localStart: "2030-01-10T18:00", monthlyPosition: 2, revision })).status).toBe(409);

  const key = randomUUID();
  const created = await send("owner", path, { ...input, revision }, "POST", key);
  expect(created.status).toBe(201);
  const { id } = meetupWriteResultSchema.parse(await created.json());
  expect(await (await send("owner", path, { ...input, revision }, "POST", key)).json()).toEqual({ id });
  const row = app.db.select().from(meetup).where(eq(meetup.id, id)).get();
  if (!row?.seriesId) throw new Error("Expected a series date");
  expect(app.db.select().from(meetupSeriesRule).where(eq(meetupSeriesRule.seriesId, row.seriesId)).all())
    .toMatchObject([{ frequency: "monthly", monthlyWeekday: 4, monthlyPosition: 3 }]);
});

it("distinguishes the fourth weekday from the last one and offers only last for a fifth", async () => {
  const input = {
    title: "Month end walk", localStart: "2030-04-25T18:00", planningZone: "UTC", utcOffsetMinutes: 0,
    durationMinutes: 60, mode: "in-person", location: "Park", frequency: "monthly", endDate: null,
  };
  const path = meetupsPath() + "/series/preview";
  const starts = async (values: object) => {
    const response = await send("owner", path, { ...input, ...values });
    expect(response.status).toBe(200);
    return z.object({ dates: z.array(z.object({ startAt: z.string() })) }).parse(await response.json()).dates.map(({ startAt }) => startAt);
  };
  expect(await starts({ monthlyPosition: 4 })).toEqual(["2030-04-25T18:00:00.000Z", "2030-05-23T18:00:00.000Z"]);
  expect(await starts({ monthlyPosition: -1 })).toEqual(["2030-04-25T18:00:00.000Z", "2030-05-30T18:00:00.000Z"]);
  expect(await starts({ localStart: "2030-05-30T18:00", monthlyPosition: -1 })).toContain("2030-06-27T18:00:00.000Z");
  expect((await send("owner", path, { ...input, localStart: "2030-05-30T18:00", monthlyPosition: 4 })).status).toBe(400);
});

it("names the new monthly rule when following dates move to another day", () => {
  const { seriesId, input } = createSeries(new Date("2031-01-16T07:37Z"));
  app.db.update(meetupSeriesRule).set({ frequency: "monthly", monthlyWeekday: 4, monthlyPosition: 3 })
    .where(eq(meetupSeriesRule.seriesId, seriesId)).run();
  const first = app.db.select().from(meetup).where(eq(meetup.seriesId, seriesId)).get();
  if (!first) throw new Error("Expected the first date");
  const review = (edit: object, scope: "one" | "future" = "future") => app.meetups().seriesEditPreview(account("owner").id, communityId, first.id,
    { scope, edit: { ...input, expectedVersion: 1, ...edit } });
  expect(review({ localStart: "2031-01-30T07:37" }).monthlyRule).toEqual({ weekday: 4, position: -1 });
  expect(review({ localStart: "2031-01-09T07:37" }).monthlyRule).toEqual({ weekday: 4, position: 2 });
  expect(review({ localStart: "2031-01-30T07:37" }, "one").monthlyRule).toBeUndefined();
  expect(review({ title: "New title" }).monthlyRule).toBeUndefined();
  expect(review({ localStart: "2031-01-16T08:37" }).monthlyRule).toBeUndefined();
});

it("names the monthly rule when the change replaces a later rule that differs", () => {
  const { seriesId, input } = createSeries(new Date("2031-01-16T09:13Z"));
  const scope = eq(meetupSeriesRule.seriesId, seriesId);
  app.db.update(meetupSeriesRule).set({ frequency: "monthly", monthlyWeekday: 4, monthlyPosition: 3 }).where(scope).run();
  const original = app.db.select().from(meetupSeriesRule).where(scope).get();
  const first = app.db.select().from(meetup).where(eq(meetup.seriesId, seriesId)).get();
  if (!original || !first) throw new Error("Expected the first date and its rule");
  // A later split repeats on the second Tuesday.
  app.db.insert(meetupSeriesRule).values({ ...original, fromOrdinal: 1, localStart: "2031-02-11T09:13", monthlyWeekday: 2, monthlyPosition: 2 }).run();
  // The next third Thursday keeps the selected rule, and still replaces the Tuesdays.
  const review = app.meetups().seriesEditPreview(account("owner").id, communityId, first.id,
    { scope: "future", edit: { ...input, localStart: "2031-02-20T09:13", expectedVersion: 1 } });
  expect(review.monthlyRule).toEqual({ weekday: 4, position: 3 });
});
