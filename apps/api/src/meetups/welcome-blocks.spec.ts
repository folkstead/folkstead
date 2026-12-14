import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { meetupDetailSchema, meetupWriteResultSchema } from "../../../../libs/contracts/src/meetup.js";
import { openDirectFixture } from "../testing/direct-messages.js";
import type { DirectFixture, DirectName } from "../testing/direct-messages.js";

let fixture: DirectFixture;
beforeAll(async () => { fixture = await openDirectFixture("welcome-block", { staff: false }); }, 30_000);
afterAll(async () => fixture?.close());

function write(name: DirectName, path: string, method: string, json?: object) {
  return fixture.app.request(path, {
    cookie: fixture.cookies[name], method, headers: { "idempotency-key": randomUUID() }, ...(json ? { json } : {}),
  });
}

async function welcome(name: DirectName, path: string) {
  const response = await fixture.app.request(path, { cookie: fixture.cookies[name] });
  expect(response.status).toBe(200);
  return meetupDetailSchema.parse(await response.json()).welcome;
}

async function arrange(communityId: string, organizer: "owner" | "other") {
  const meetups = `/api/communities/${communityId}/meetups`;
  const created = await write(organizer, meetups, "POST", {
    title: "Seed swap", description: "", localStart: "2040-07-10T10:00", planningZone: "UTC", utcOffsetMinutes: 0,
    durationMinutes: 60, mode: "in-person", location: "Library",
  });
  expect(created.status).toBe(201);
  const { id } = meetupWriteResultSchema.parse(await created.json());
  const path = `${meetups}/${id}`;
  for (const who of ["alice", "bob"] as const) {
    expect((await write(who, path + "/rsvp", "PUT", {
      proposalRevision: 1, expectedRsvpVersion: 0, answer: "yes", participationMode: null, declineReason: null,
    })).status).toBe(200);
  }
  expect((await write(organizer, path + "/confirm", "POST", { expectedVersion: 1 })).status).toBe(200);
  const change = (name: DirectName, input: object) => write(name, path + "/welcome", "PUT", { proposalRevision: 1, ...input });
  expect((await change("alice", { action: "volunteer", shareName: true })).status).toBe(200);
  const offer = (await welcome("bob", path))?.volunteers[0];
  if (!offer) throw new Error("Expected Alice’s offer");
  expect((await change("bob", { action: "request", offerId: offer.id, shareName: true })).status).toBe(200);
  const request = (await welcome("bob", path))?.greeting;
  if (!request) throw new Error("Expected Bob’s request");
  expect((await change("alice", { action: "accept", requestId: request.id })).status).toBe(200);
  return path;
}

it("permanently ends a greeting on a real DM block without affecting the same accounts in another community", async () => {
  const path = await arrange(fixture.communityId, "owner");
  const elsewhere = await arrange(fixture.otherCommunityId, "other");
  expect((await welcome("bob", path))?.greeting).toMatchObject({ status: "accepted", displayName: "Alice" });
  const conversation = await fixture.between("bob", "alice");
  const block = `${fixture.base()}/${conversation}/block`;
  // Do not load either Meetup between block and unblock: the block write must end the request itself.
  expect((await write("bob", block, "PUT")).status).toBe(200);
  expect((await write("bob", block, "DELETE")).status).toBe(200);
  for (const who of ["alice", "bob"] as const) {
    expect(await welcome(who, path)).toMatchObject({ greeting: null, incoming: [], ended: true });
  }
  expect((await welcome("bob", elsewhere))?.greeting).toMatchObject({ status: "accepted", displayName: "Alice elsewhere" });
}, 15_000);
