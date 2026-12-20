import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { meetupDetailSchema, meetupWriteResultSchema } from "#contracts/meetup";
import { attendanceSharingSchema } from "#meetups/contracts";
import { memberExtensions } from "#platform/api";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { membership } from "#platform/api/schema";
import { MeetupsModule } from "./meetups.module.js";
import { quietMeetupChat } from "./quiet-meetup-chat.js";
import { meetupAttendanceSharing } from "./schema.js";

let app: FeatureTestApp;
let owner: string;
let guest: string;
let outsider: string;
let firstId: string;
let secondId: string;
let guestFirstMemberId: string;

const sharingPath = (id: string) => `/api/communities/${id}/attendance-sharing/me`;
const meetupsPath = (id: string) => `/api/communities/${id}/meetups`;
const schedule = {
  title: "Coffee meetup", description: "", localStart: "2040-01-15T15:00", planningZone: "America/New_York", utcOffsetMinutes: -300,
  durationMinutes: 60, mode: "in-person", location: "Community room",
};
const yes = { proposalRevision: 1, expectedRsvpVersion: 0, answer: "yes", participationMode: null, declineReason: null };

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => [MeetupsModule.register(db, auth, quietMeetupChat(), memberExtensions())]);
  const ownerAccount = app.register("sharing-owner@example.test");
  const guestAccount = app.register("sharing-guest@example.test");
  app.register("sharing-outsider@example.test");
  owner = app.signIn("sharing-owner@example.test");
  guest = app.signIn("sharing-guest@example.test");
  outsider = app.signIn("sharing-outsider@example.test");
  firstId = app.createCommunity(ownerAccount, "Sharing first", "Organizer");
  secondId = app.createCommunity(ownerAccount, "Sharing second", "Organizer");
  guestFirstMemberId = randomUUID();
  app.db.insert(membership).values([
    { id: guestFirstMemberId, communityId: firstId, accountId: guestAccount, displayName: "Guest in first", role: "member", createdAt: new Date() },
    { id: randomUUID(), communityId: secondId, accountId: guestAccount, displayName: "Guest in second", role: "member", createdAt: new Date() },
  ]).run();
});
afterAll(async () => app?.close());

function put(communityId: string, json: object, cookie = guest) {
  return app.request(sharingPath(communityId), { method: "PUT", json, cookie });
}

async function shown(communityId: string, cookie = guest) {
  const response = await app.request(sharingPath(communityId), { cookie });
  expect(response.status).toBe(200);
  return attendanceSharingSchema.parse(await response.json()).shown;
}

async function setShown(communityId: string, value: boolean) {
  const response = await put(communityId, { shown: value, expectedShown: !value });
  expect(response.status).toBe(200);
  expect(attendanceSharingSchema.parse(await response.json())).toEqual({ shown: value });
}

async function reply(communityId: string) {
  const created = await app.request(meetupsPath(communityId), {
    method: "POST", json: schedule, cookie: owner, headers: { "idempotency-key": randomUUID() },
  });
  expect(created.status).toBe(201);
  const url = meetupsPath(communityId) + "/" + meetupWriteResultSchema.parse(await created.json()).id;
  const saved = await app.request(url + "/rsvp", { method: "PUT", json: yes, cookie: guest, headers: { "idempotency-key": randomUUID() } });
  expect(saved.status).toBe(200);
  return url;
}

async function detail(url: string, cookie = owner) {
  const response = await app.request(url, { cookie });
  expect(response.status).toBe(200);
  return meetupDetailSchema.parse(await response.json());
}

it("defaults on: a Yes is listed without any sharing input, and the viewer's own setting says so", async () => {
  expect(await shown(firstId)).toBe(true);
  const url = await reply(firstId);
  expect(await detail(url)).toMatchObject({
    counts: { yes: 1, maybe: 0, no: 0 }, attendees: [{ displayName: "Guest in first", answer: "yes", participationMode: "in-person" }],
  });
  expect((await detail(url, guest)).ownAttendanceShown).toBe(true);
});

it("applies to replies already saved, in both directions, and leaves the counts alone", async () => {
  const url = await reply(firstId);
  try {
    await setShown(firstId, false);
    expect(await detail(url)).toMatchObject({ counts: { yes: 1, maybe: 0, no: 0 }, attendees: [] });
    expect((await detail(url, guest)).ownAttendanceShown).toBe(false);
    await setShown(firstId, true);
    expect((await detail(url)).attendees).toEqual([{ displayName: "Guest in first", answer: "yes", participationMode: "in-person" }]);
    expect((await detail(url, guest)).ownAttendanceShown).toBe(true);
  } finally {
    app.db.delete(meetupAttendanceSharing).where(eq(meetupAttendanceSharing.memberId, guestFirstMemberId)).run();
  }
});

it("marks only the viewer's own row, for every viewer, and lists nobody who was not listed", async () => {
  const bystander = app.register("sharing-bystander@example.test");
  app.db.insert(membership).values({
    id: randomUUID(), communityId: firstId, accountId: bystander, displayName: "Bystander in first", role: "member", createdAt: new Date(),
  }).run();
  const bystanderCookie = app.signIn("sharing-bystander@example.test");
  const url = await reply(firstId);
  const row = { displayName: "Guest in first", answer: "yes", participationMode: "in-person" };
  expect((await detail(url, guest)).attendees).toEqual([{ ...row, isViewer: true }]);
  // The organizer, who owns the community, and a member who has not replied get the row with no mark.
  expect((await detail(url)).attendees).toEqual([row]);
  expect((await detail(url, bystanderCookie)).attendees).toEqual([row]);
  try {
    await setShown(firstId, false);
    // A hidden name has no row, even for the member who hid it.
    for (const cookie of [guest, owner, bystanderCookie]) expect((await detail(url, cookie)).attendees).toEqual([]);
  } finally {
    app.db.delete(meetupAttendanceSharing).where(eq(meetupAttendanceSharing.memberId, guestFirstMemberId)).run();
  }
});

it("is separate in each community", async () => {
  const first = await reply(firstId);
  const second = await reply(secondId);
  try {
    await setShown(firstId, false);
    expect(await shown(secondId)).toBe(true);
    expect((await detail(first)).attendees).toEqual([]);
    expect((await detail(second)).attendees).toEqual([{ displayName: "Guest in second", answer: "yes", participationMode: "in-person" }]);
  } finally {
    app.db.delete(meetupAttendanceSharing).where(eq(meetupAttendanceSharing.memberId, guestFirstMemberId)).run();
  }
});

it("refuses a stale write and changes nothing", async () => {
  const response = await put(firstId, { shown: false, expectedShown: false });
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ code: "MEETUP_STALE" });
  expect(await shown(firstId)).toBe(true);
});

it("rejects unknown fields and a missing expected value", async () => {
  expect((await put(firstId, { shown: false })).status).toBe(400);
  expect((await put(firstId, { shown: false, expectedShown: true, extra: 1 })).status).toBe(400);
  expect(await shown(firstId)).toBe(true);
});

it("is for active members only, like every other member endpoint", async () => {
  expect((await app.request(sharingPath(firstId), { cookie: outsider })).status).toBe(404);
  expect((await put(firstId, { shown: false, expectedShown: true }, outsider)).status).toBe(404);
  try {
    for (const status of ["suspended", "revoked"] as const) {
      app.db.update(membership).set({ status }).where(eq(membership.id, guestFirstMemberId)).run();
      expect((await app.request(sharingPath(firstId), { cookie: guest })).status).toBe(404);
      expect((await put(firstId, { shown: false, expectedShown: true })).status).toBe(404);
    }
  } finally {
    app.db.update(membership).set({ status: "active" }).where(eq(membership.id, guestFirstMemberId)).run();
  }
  expect(await shown(firstId)).toBe(true);
});
