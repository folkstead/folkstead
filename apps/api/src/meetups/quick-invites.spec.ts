import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import { chatPageSchema } from "../../../../libs/contracts/src/chat.js";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { quickInviteSchema, quickInvitesSchema } from "../../../../libs/contracts/src/quick-invite.js";
import { membership, user } from "#platform/api/schema";
import { quickInvite } from "#meetups/api";
import { openTestApp } from "../testing/test-app.js";
import { homePath, meetupsHome } from "../testing/meetups-home.js";

const people = ["host", "member", "other"] as const;
type Person = (typeof people)[number];
const headers = () => ({ "idempotency-key": randomUUID() });

async function scenario() {
  const app = await openTestApp();
  try {
    const cookies = new Map<Person, string>();
    for (const person of people) {
      const email = person + "-quick-invites@example.test";
      await app.register(email);
      cookies.set(person, await app.signIn(email));
    }
    function cookie(person: Person) {
      const value = cookies.get(person);
      if (!value) throw new Error("Missing test session");
      return value;
    }
    async function community(name: string) {
      const response = await app.request("/api/communities", {
        cookie: cookie("host"), headers: headers(),
        json: { name, purpose: "Talk together", guidelines: "Be kind", displayName: "Host", theme: "grove" },
      });
      return communitySchema.parse(await response.json());
    }
    const garden = await community("Garden");
    const library = await community("Library");
    for (const person of ["member", "other"] as const) {
      const account = app.db.select().from(user).where(eq(user.email, person + "-quick-invites@example.test")).get();
      if (!account) throw new Error("Missing test account");
      app.db.insert(membership).values({
        id: randomUUID(), communityId: garden.id, accountId: account.id, displayName: person === "member" ? "Community Member" : "Other Member",
        role: "member", createdAt: new Date(),
      }).run();
    }
    const base = (id = garden.id) => `/api/communities/${id}/meetups/quick-invites`;
    const input = { title: "Coffee today?", startAt: new Date(Date.now() + 3_600_000).toISOString(), mode: "in-person", place: "Garden cafe", address: "" };
    const create = (json = input, key = headers()) => app.request(base(), { cookie: cookie("host"), headers: key, json });
    async function detail(person: Person, id: string) {
      return quickInviteSchema.parse(await (await app.request(base() + "/" + id, { cookie: cookie(person) })).json());
    }
    async function list(person: Person) {
      return quickInvitesSchema.parse(await (await app.request(base(), { cookie: cookie(person) })).json());
    }
    async function cards(person: Person) {
      const response = await app.request(`/api/communities/${garden.id}/chat/community/messages`, { cookie: cookie(person) });
      return chatPageSchema.parse(await response.json()).items.flatMap((message) => message.quickInvite ? [message.quickInvite] : []);
    }
    function interest(id: string, interested: boolean, expectedVersion = 1, key = headers()) {
      return app.request(base() + "/" + id + "/interest", {
        cookie: cookie("member"), method: "PUT", headers: key, json: { interested, expectedVersion },
      });
    }
    return { app, cookie, garden, library, base, input, create, detail, list, cards, interest };
  } catch (error) {
    await app.close();
    throw error;
  }
}

it("posts a quick invite once and returns it as an active community invite", { timeout: 30_000 }, async () => {
  const f = await scenario();
  try {
    const key = headers();
    const posted = await f.create(f.input, key);
    expect(posted.status).toBe(201);
    const invite = quickInviteSchema.parse(await posted.json());
    expect(invite).toMatchObject({ title: f.input.title, organizer: { displayName: "Host" }, status: "active" });
    expect((await f.create(f.input, key)).status).toBe(201);
    expect((await f.create({ ...f.input, title: "Different operation" }, key)).status).toBe(409);
    expect(await f.list("member")).toMatchObject({ active: [{ id: invite.id, title: f.input.title }], history: [] });
    expect(await f.cards("member")).toMatchObject([{ id: invite.id, title: f.input.title, status: "active" }]);
    const home = await f.app.request(homePath(f.garden.id), { cookie: f.cookie("member") });
    expect(meetupsHome(await home.json()).quickInvites).toEqual([{
      id: invite.id, title: f.input.title, startAt: f.input.startAt, mode: "in-person", place: "Garden cafe", address: "",
    }]);
    expect((await f.app.request(f.base(f.library.id) + "/" + invite.id, { cookie: f.cookie("host") })).status).toBe(404);
    expect((await f.app.request(f.base(f.library.id), { cookie: f.cookie("member") })).status).toBe(404);
  } finally {
    await f.app.close();
  }
});

it("closes at the exact start and accepts the 24-hour upper edge", { timeout: 30_000 }, async () => {
  const f = await scenario();
  const now = Date.now();
  vi.setSystemTime(now);
  try {
    const inputAt = (difference: number) => ({ ...f.input, startAt: new Date(now + difference).toISOString() });
    expect((await f.create(inputAt(0))).status).toBe(400);
    expect((await f.create(inputAt(24 * 3_600_000 + 1))).status).toBe(400);
    const upper = await f.create({ ...inputAt(24 * 3_600_000), mode: "online", place: "" });
    expect(upper.status).toBe(201);
    const posted = await f.create(inputAt(1000));
    expect(posted.status).toBe(201);
    const { id } = quickInviteSchema.parse(await posted.json());
    vi.setSystemTime(now + 1000);
    expect((await f.interest(id, true)).status).toBe(409);
    expect((await f.list("member")).history).toEqual([{ id, title: f.input.title, startAt: inputAt(1000).startAt, status: "ended" }]);
    expect(await f.cards("member")).toEqual(expect.arrayContaining([expect.objectContaining({ id, status: "ended" })]));
  } finally {
    vi.useRealTimers();
    await f.app.close();
  }
});

it("keeps named interest organizer-only and reconciles edits and cancellation with concurrent writes", { timeout: 30_000 }, async () => {
  const f = await scenario();
  try {
    const { id } = quickInviteSchema.parse(await (await f.create()).json());
    const key = headers();
    expect((await f.interest(id, true, 1, key)).status).toBe(200);
    expect(await f.detail("host", id)).toMatchObject({ roster: [{ displayName: "Community Member" }], interestCount: 1 });
    expect(await f.detail("other", id)).toMatchObject({ roster: null, interestCount: 1 });
    const privacy = await f.app.request(`/api/communities/${f.garden.id}/attendance-sharing/me`, {
      cookie: f.cookie("member"), method: "PUT", json: { shown: false, expectedShown: true },
    });
    expect(privacy.status).toBe(200);
    expect(await f.detail("host", id)).toMatchObject({ roster: [], interestCount: 1 });
    expect((await f.interest(id, false)).status).toBe(200);
    expect((await f.interest(id, true, 1, key)).status).toBe(200);
    expect(await f.detail("host", id)).toMatchObject({ interestCount: 0 });

    const detailPath = f.base() + "/" + id;
    const edit = (person: Person) => f.app.request(detailPath, { cookie: f.cookie(person), method: "PATCH", headers: headers(),
      json: { ...f.input, title: "Tea today?", expectedVersion: 1 } });
    expect((await edit("other")).status).toBe(403);
    const [changed, interest] = await Promise.all([edit("host"), f.interest(id, true)]);
    expect(changed.status).toBe(200);
    expect([200, 409]).toContain(interest.status);
    expect(await f.cards("member")).toMatchObject([{ id, title: "Tea today?", version: 2 }]);

    const [cancelled, joining] = await Promise.all([
      f.app.request(detailPath + "/cancel", { cookie: f.cookie("host"), headers: headers(), json: { expectedVersion: 2 } }),
      f.interest(id, true, 2),
    ]);
    expect(cancelled.status).toBe(200);
    expect([200, 409]).toContain(joining.status);
    expect((await f.interest(id, true, 2)).status).toBe(409);
    expect(await f.list("member")).toMatchObject({ active: [], history: [{ id, status: "cancelled" }] });
    expect(await f.cards("member")).toEqual([{ status: "cancelled" }]);
    expect(f.app.db.select().from(quickInvite).where(eq(quickInvite.id, id)).get()?.version).toBe(3);
  } finally {
    await f.app.close();
  }
});
