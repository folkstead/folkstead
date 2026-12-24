import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { z } from "zod";
import type { CommunityLiveTopic } from "#contracts/community-live";
import { blockBetween, setSwitches } from "../testing/community-world.js";
import { openDirectFixture } from "../testing/direct-messages.js";
import type { DirectFixture, DirectName } from "../testing/direct-messages.js";
import { connected, eventsPath, hears, listening, quiet, reading } from "../testing/live-stream.js";
import type { LiveStream } from "../testing/live-stream.js";
import { mailedLink } from "#platform/api-testing";

let f: DirectFixture;

beforeAll(async () => { f = await openDirectFixture("community-live-topics"); });
afterAll(async () => f?.close());

const saved = z.looseObject({ id: z.uuid() });
const path = (area: string, communityId = f.communityId) => `/api/communities/${communityId}/${area}`;
const invites = (communityId?: string) => path("meetups/quick-invites", communityId);
const ideas = (communityId?: string) => path("activity-ideas", communityId);
const threads = (communityId?: string) => path("threads", communityId);
const messages = (feed: "announcements" | "community") => path(`chat/${feed}/messages`);

function send(name: DirectName, method: string, to: string, json: object, key: string = randomUUID()) {
  return f.app.request(to, { cookie: f.cookies[name], method, headers: { "idempotency-key": key }, json });
}

async function idOf(response: Response) {
  expect(response.ok, String(response.status)).toBe(true);
  return saved.parse(await response.json()).id;
}

const invite = (title = "Coffee in an hour?") => ({
  title, startAt: new Date(Date.now() + 3 * 3_600_000).toISOString(), mode: "in-person", place: "Corner cafe", address: "",
});

/** Sends a change and expects each topic once, then sends it again as a retry and expects none. */
function changing(stream: LiveStream, topics: readonly CommunityLiveTopic[]) {
  return async (name: DirectName, method: string, to: string, json: object, heard = topics) => {
    const key = randomUUID();
    const response = await send(name, method, to, json, key);
    expect(response.ok, `${method} ${to}: ${response.status}`).toBe(true);
    await hears(stream, heard, `${method} ${to}`);
    const repeated = await send(name, method, to, json, key);
    expect(repeated.ok, `repeated ${method} ${to}: ${repeated.status}`).toBe(true);
    expect(await stream.next(quiet), `repeated ${method} ${to}`).toBe("timeout");
    return response;
  };
}

async function refused(stream: LiveStream, ...responses: Promise<Response>[]) {
  for (const response of await Promise.all(responses)) expect(response.ok, String(response.status)).toBe(false);
  expect(await stream.next(quiet)).toBe("timeout");
}

it("wakes Quick Invites and Home for each saved change to a quick invite", async () => {
  await listening(f, ["dave"], async (stream) => {
    const dave = stream("dave");
    const change = changing(dave, ["quick-invites", "home"]);
    const details = invite();
    const id = await idOf(await change("alice", "POST", invites(), details));
    const one = `${invites()}/${id}`;
    await change("bob", "PUT", one + "/interest", { interested: true, expectedVersion: 1 });
    // Already interested, under a new key: nothing changed.
    expect((await send("bob", "PUT", one + "/interest", { interested: true, expectedVersion: 1 })).ok).toBe(true);
    expect((await send("alice", "PATCH", one, { ...details, expectedVersion: 1 })).ok).toBe(true);
    expect(await dave.next(quiet)).toBe("timeout");
    await change("bob", "PUT", one + "/interest", { interested: false, expectedVersion: 1 });
    await change("alice", "PATCH", one, { ...details, title: "Tea in an hour?", expectedVersion: 1 });
    await refused(dave,
      send("alice", "PATCH", one, { ...details, title: "Too late", expectedVersion: 1 }),
      send("bob", "POST", one + "/cancel", { expectedVersion: 2 }),
      send("alice", "POST", invites(), { ...details, startAt: "2020-01-01T10:00:00.000Z" }));
    await change("alice", "POST", one + "/cancel", { expectedVersion: 2 });
    await refused(dave, send("bob", "PUT", one + "/interest", { interested: true, expectedVersion: 3 }));
  });
}, 30_000);

it("wakes Activity Ideas and Home for each saved change to an idea, and Meetups once it becomes one", async () => {
  await listening(f, ["dave"], async (stream) => {
    const dave = stream("dave");
    const change = changing(dave, ["activity-ideas", "home"]);
    const suggest = async () => `${ideas()}/${await idOf(await change("alice", "POST", ideas(), { title: "Bike repair", description: "" }))}`;
    const one = await suggest();
    await change("bob", "PUT", one + "/interest", { interested: true });
    await change("bob", "PUT", one + "/interest", { interested: false });
    // Home does not show who offered to organize.
    await change("bob", "PUT", one + "/volunteer", { volunteering: true, expectedVersion: 1 }, ["activity-ideas"]);
    const plan = {
      title: "Bike repair", description: "", localStart: "2040-01-15T15:00", planningZone: "UTC", utcOffsetMinutes: 0, durationMinutes: 60, mode: "in-person", location: "Shed",
    };
    await refused(dave,
      send("carol", "PUT", one + "/volunteer", { volunteering: true, expectedVersion: 2 }),
      send("carol", "POST", one + "/proposal", { ...plan, expectedVersion: 2 }),
      send("bob", "POST", one + "/close", { expectedVersion: 2 }),
      send("alice", "POST", ideas(), { title: "", description: "" }));
    await change("bob", "POST", one + "/proposal", { ...plan, expectedVersion: 2 }, ["activity-ideas", "meetups", "home"]);
    await change("alice", "POST", await suggest() + "/close", { expectedVersion: 1 });
  });
}, 30_000);

it("wakes Discussions, and not Home, for a topic, a reply, and a changed outcome", async () => {
  await listening(f, ["dave"], async (stream) => {
    const dave = stream("dave");
    const change = changing(dave, ["discussions"]);
    const one = `${threads()}/${await idOf(await change("alice", "POST", threads(), { title: "Seed library", body: "Who has seeds?" }))}`;
    const replyId = await idOf(await change("bob", "POST", one + "/replies", { body: "I do." }));
    await change("alice", "PUT", one + "/outcome", { replyId });
    await refused(dave,
      send("bob", "PUT", one + "/outcome", { replyId: null }),
      send("bob", "POST", one + "/replies", { body: "" }),
      send("bob", "POST", `${threads()}/${randomUUID()}/replies`, { body: "Lost" }));
    await change("alice", "PUT", one + "/outcome", { replyId: null });
  });
}, 30_000);

it("wakes Home for what it shows of Chat, and only the reader when their own unread counts change", async () => {
  await listening(f, ["bob", "dave"], async (stream) => {
    const dave = stream("dave");
    const bob = stream("bob");
    const both = () => Promise.all([hears(dave, ["home"]), hears(bob, ["home"])]);
    const nobody = async () => { expect(await Promise.all([dave.next(quiet), bob.next(quiet)])).toEqual(["timeout", "timeout"]); };

    const key = randomUUID();
    const post = () => send("owner", "POST", messages("announcements"), { body: "Garden day on Saturday" }, key);
    const announcement = await idOf(await post());
    await both();
    expect((await post()).ok).toBe(true);
    expect((await send("bob", "POST", messages("announcements"), { body: "Not mine to post" })).ok).toBe(false);
    await nobody();
    const one = `${messages("announcements")}/${announcement}`;
    expect((await send("owner", "PATCH", one, { body: "Garden day on Sunday", expectedVersion: 1, operationKey: randomUUID() })).ok).toBe(true);
    await both();
    expect((await send("alice", "PUT", one + "/reactions", { emoji: "like", active: true, operationKey: randomUUID() })).ok).toBe(true);
    await nobody();

    const message = `${messages("community")}/${await idOf(await send("alice", "POST", messages("community"), { body: "Hello everyone" }))}`;
    await both();
    // Reading is private: only the reader's own pages hear of it, and only when it moved.
    const sequence = z.looseObject({ items: z.array(z.looseObject({ sequence: z.number() })) })
      .parse(await (await f.app.request(messages("community"), { cookie: f.cookies.bob })).json()).items.at(-1)?.sequence;
    const read = () => send("bob", "PUT", path("chat/community/read"), { sequence });
    expect((await read()).ok).toBe(true);
    await hears(bob, ["home"]);
    expect((await read()).ok).toBe(true);
    await nobody();
    expect((await send("alice", "PATCH", message, { body: "Hello all", expectedVersion: 1, operationKey: randomUUID() })).ok).toBe(true);
    await nobody();
    const removal = { expectedVersion: 2, operationKey: randomUUID() };
    expect((await send("alice", "DELETE", message, removal)).ok).toBe(true);
    await both();
    expect((await send("alice", "DELETE", message, removal)).ok).toBe(true);
    await nobody();

    // Direct messages belong to two people, so the community hears nothing.
    expect((await f.send("alice", await f.between("alice", "bob"), "Just between us")).status).toBe(201);
    await nobody();
  });
}, 30_000);

it("wakes Home when someone joins, and not for a refused acceptance", async () => {
  await listening(f, ["dave"], async (stream) => {
    const email = "community-live-topics-newcomer@example.test";
    await f.app.register(email);
    const cookie = await f.app.signIn(email);
    expect((await f.app.request(path("invitations"), { cookie: f.cookies.owner, json: { email } })).status).toBe(201);
    const mail = f.app.inbox.messages.findLast(({ to }) => to === email);
    const token = mailedLink(mail?.text ?? "").pathname.split("/").at(-1);
    const accept = (guidelines: string) => f.app.request(`/api/invitations/${token}/accept`, { cookie, json: { displayName: "Newcomer", guidelinesAccepted: true, guidelines } });
    expect((await accept("Something else")).ok).toBe(false);
    expect(await stream("dave").next(quiet)).toBe("timeout");
    expect((await accept("Be kind.")).status).toBe(201);
    await hears(stream("dave"), ["home"]);
    expect((await accept("Be kind.")).ok).toBe(false);
    expect(await stream("dave").next(quiet)).toBe("timeout");
  });
});

it("names only the topic, so a blocked member never learns what changed, and no other community hears it", async () => {
  blockBetween(f.app, f.communityId, f.member("carol").id, f.member("alice").id, f.member("carol").id);
  const elsewhere = reading(await f.app.request(eventsPath(f.otherCommunityId), { cookie: f.cookies.bob }));
  try {
    expect(await elsewhere.next()).toEqual(connected);
    await listening(f, ["carol"], async (stream) => {
      const ids = [
        await idOf(await send("alice", "POST", invites(), invite("Hidden coffee"))),
        await idOf(await send("alice", "POST", ideas(), { title: "Hidden idea", description: "" })),
        await idOf(await send("alice", "POST", threads(), { title: "Hidden topic", body: "Hidden words" })),
        await idOf(await send("alice", "POST", messages("community"), { body: "Hidden message" })),
      ];
      const heard = new Set<string>();
      for (let event = await stream("carol").next(quiet); event !== "timeout"; event = await stream("carol").next(quiet)) {
        if (event === "closed") throw new Error("The stream closed");
        expect(Object.keys(event)).toEqual(["topic"]);
        heard.add(event.topic ?? "none");
      }
      expect([...heard].sort()).toEqual(["activity-ideas", "discussions", "home", "quick-invites"]);
      for (const hidden of [...ids, f.communityId, f.member("alice").id, "Hidden", "Alice"]) expect(stream("carol").received).not.toContain(hidden);
      for (const [area, title] of [[invites(), "Hidden coffee"], [ideas(), "Hidden idea"]] as const) {
        const response = await f.app.request(area, { cookie: f.cookies.carol });
        expect(response.status).toBe(200);
        expect(await response.text()).not.toContain(title);
      }
      expect(await elsewhere.next(quiet)).toBe("timeout");

      for (const [to, json] of [[invites(f.otherCommunityId), invite()], [ideas(f.otherCommunityId), { title: "Elsewhere", description: "" }],
        [threads(f.otherCommunityId), { title: "Elsewhere", body: "Only there" }]] as const) {
        expect((await send("bob", "POST", to, json)).ok).toBe(true);
      }
      await hears(elsewhere, ["quick-invites", "home", "activity-ideas", "home", "discussions"]);
      expect(await stream("carol").next(quiet)).toBe("timeout");
    });
  } finally {
    await elsewhere.cancel();
  }
}, 30_000);

it("stays quiet for an area that is off", async () => {
  setSwitches(f.app, f.communityId, { discussions: "off", meetups: "off" });
  try {
    await listening(f, ["bob"], async (stream) => {
      await refused(stream("bob"),
        send("alice", "POST", invites(), invite()),
        send("alice", "POST", ideas(), { title: "Off", description: "" }),
        send("alice", "POST", threads(), { title: "Off", body: "Off" }));
    });
  } finally {
    setSwitches(f.app, f.communityId, {});
  }
});
