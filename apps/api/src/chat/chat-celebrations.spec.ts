import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import { communitiesDashboardSchema } from "#communities/contracts";
import { chatPinsPageSchema, chatSearchPageSchema, chatUnreadSummarySchema } from "#chat/contracts";
import { celebrationMilestoneLabel, chatArrivalSchema, chatChangesSchema, chatMessageSchema, chatPageSchema } from "../../../../libs/contracts/src/chat.js";
import type { ChatArrival } from "../../../../libs/contracts/src/chat.js";
import type { ChatMessage } from "../../../../libs/contracts/src/chat.js";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { featureSettingsSchema } from "../../../../libs/contracts/src/features.js";
import { celebrationSettingsSchema, profileDateSettingsSchema, selfProfileDatesSchema } from "#profile-dates/contracts";
import { chatCelebration, chatMessage, profileDateCelebration, profileDateEntry } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import { community, membership, user } from "#platform/api/schema";

const people = ["owner", "alice", "bob", "carol", "outsider"] as const;
type Person = (typeof people)[number];
// Every scenario registers and signs in five people, and password hashing is slow on a busy runner.
const heavy = { timeout: 30_000 };

// The dates sit well past today, so the API's own timer, which reads the real clock, never finds them due. Each test then
// publishes at the instant it chooses.
const at = (iso: string) => new Date(iso);
const noon = at("2041-03-10T12:00:00Z");
const weekAgo = "2041-03-03";

async function openScenario() {
  const app = await openTestApp();
  const cookies = new Map<Person, string>();
  for (const person of people) {
    const email = `celebration-${person}@example.test`;
    await app.register(email);
    cookies.set(person, await app.signIn(email));
  }
  const cookie = (person: Person) => {
    const value = cookies.get(person);
    if (!value) throw new Error("Missing cookie " + person);
    return value;
  };
  const accountId = (person: Person) => {
    const row = app.db.select({ id: user.id }).from(user).where(eq(user.email, `celebration-${person}@example.test`)).get();
    if (!row) throw new Error("Missing account " + person);
    return row.id;
  };
  const base = (communityId: string) => `/api/communities/${communityId}/chat/community`;
  const profile = (communityId: string) => `/api/communities/${communityId}/profile-dates`;
  const memberId = (communityId: string, person: Person) => {
    const found = app.db.select().from(membership).where(eq(membership.accountId, accountId(person))).all().find((item) => item.communityId === communityId);
    if (!found) throw new Error("Missing membership " + person);
    return found.id;
  };

  async function createCommunity(name: string, owner: Person = "owner") {
    const response = await app.request("/api/communities", {
      cookie: cookie(owner), headers: { "idempotency-key": randomUUID() },
      json: { name, purpose: "Talk together", guidelines: "Be kind", displayName: "Owner", theme: "grove" },
    });
    expect(response.status).toBe(201);
    return communitySchema.parse(await response.json()).id;
  }
  function addMember(communityId: string, person: Person, displayName: string) {
    const id = randomUUID();
    app.db.insert(membership).values({ id, communityId, accountId: accountId(person), displayName, role: "member", createdAt: new Date() }).run();
    return id;
  }

  // Two full-date fields and a birthday, laid out by the owner. `ownerCookie` is whoever owns the community.
  async function setupFields(communityId: string, owner: Person = "owner") {
    const date = (name: string, format: "full-date" | "month-day") => ({
      id: randomUUID(), name, type: "date" as const, format, helpText: "", archived: false, sharing: "member-chooses" as const,
    });
    const sober = date("Sober Date", "full-date");
    const anniversary = date("Anniversary", "full-date");
    const birthday = date("Birthday", "month-day");
    const fields = [sober, anniversary, birthday];
    const sections = [{ id: randomUUID(), name: "Dates", icon: null, fieldIds: fields.map(({ id }) => id), subsections: [] }];
    async function layout(archive: string[] = [], names: Record<string, string> = {}) {
      const current = profileDateSettingsSchema.parse(await (await app.request(profile(communityId) + "/settings", { cookie: cookie(owner) })).json());
      const ownIds = new Set<string>(fields.map(({ id }) => id));
      const preserved = current.fields.filter(({ id }) => !ownIds.has(id)).map((field) => ({ ...field, archived: true }));
      const response = await app.request(profile(communityId) + "/settings", {
        method: "PUT", cookie: cookie(owner), json: {
          expectedRevision: current.revision,
          fields: [...preserved, ...fields.map((field) => ({ ...field, name: names[field.id] ?? field.name, archived: archive.includes(field.id) }))],
          layout: { sections: sections.map((section) => ({ ...section, fieldIds: section.fieldIds.filter((id) => !archive.includes(id)) })) },
        },
      });
      expect(response.status).toBe(200);
    }
    await layout();
    return { sober, anniversary, birthday, layout };
  }
  async function putCelebrations(communityId: string, body: object, owner: Person = "owner") {
    return app.request(profile(communityId) + "/celebrations", { method: "PUT", cookie: cookie(owner), json: body });
  }
  // The owner's Celebrations switch on the Features page.
  async function setFeature(communityId: string, mode: "on" | "off", owner: Person = "owner") {
    const features = featureSettingsSchema.parse(await (await app.request(`/api/communities/${communityId}/features`, { cookie: cookie(owner) })).json()).features;
    const current = features.find(({ id }) => id === "celebrations")?.mode;
    if (current === mode) return;
    const response = await app.request(`/api/communities/${communityId}/features/celebrations`, { method: "PATCH", cookie: cookie(owner), json: { mode, expectedMode: current } });
    expect(response.status).toBe(200);
  }
  // The field chosen on the Celebrations page.
  async function chooseField(communityId: string, fieldId: string, owner: Person = "owner") {
    const current = celebrationSettingsSchema.parse(await (await app.request(profile(communityId) + "/celebrations", { cookie: cookie(owner) })).json());
    if (current.fieldId === fieldId) return;
    const response = await putCelebrations(communityId, { fieldId, expected: { fieldId: current.fieldId } }, owner);
    expect(response.status).toBe(200);
  }
  async function enable(communityId: string, fieldId: string, owner: Person = "owner") {
    await setFeature(communityId, "on", owner);
    await chooseField(communityId, fieldId, owner);
  }
  async function setSwitch(communityId: string, celebrations: "on" | "off", fieldId: string, owner: Person = "owner") {
    await setFeature(communityId, celebrations, owner);
    await chooseField(communityId, fieldId, owner);
  }
  async function consent(communityId: string, person: Person, fieldId: string, value: boolean) {
    const response = await app.request(profile(communityId) + `/me/${fieldId}/celebration`, { method: "PUT", cookie: cookie(person), json: { consent: value } });
    expect(response.status).toBe(200);
  }
  async function saveDate(communityId: string, person: Person, fieldId: string, value: string, shared = false) {
    const self = selfProfileDatesSchema.parse(await (await app.request(profile(communityId) + "/me", { cookie: cookie(person) })).json());
    const field = self.fields.find(({ id }) => id === fieldId);
    const response = await app.request(profile(communityId) + `/me/${fieldId}`, {
      method: "PUT", cookie: cookie(person), json: { expectedRevision: self.revision, expectedVersion: field?.version ?? 0, value, shared },
    });
    expect(response.status).toBe(204);
  }
  async function pageText(communityId: string, person: Person) {
    const response = await app.request(base(communityId) + "/messages", { cookie: cookie(person) });
    expect(response.status).toBe(200);
    return response.text();
  }
  async function page(communityId: string, person: Person) {
    return chatPageSchema.parse(JSON.parse(await pageText(communityId, person)));
  }
  async function cards(communityId: string, person: Person = "owner") {
    return (await page(communityId, person)).items.filter(({ notice }) => notice?.kind === "celebration");
  }
  async function changes(communityId: string, person: Person, after: number) {
    const response = await app.request(base(communityId) + `/changes?after=${after}`, { cookie: cookie(person) });
    expect(response.status).toBe(200);
    return chatChangesSchema.parse(await response.json());
  }
  async function unread(communityId: string, person: Person) {
    const response = await app.request(`/api/communities/${communityId}/chat/unread`, { cookie: cookie(person) });
    expect(response.status).toBe(200);
    return chatUnreadSummarySchema.parse(await response.json());
  }
  /** A community whose owner celebrates the Sober Date, and Alice (Dana) who consented with a date a week before `weekAgo + 7`. */
  async function celebrating(name: string, value = weekAgo) {
    const communityId = await createCommunity(name);
    const aliceId = addMember(communityId, "alice", "Dana");
    addMember(communityId, "bob", "Bob");
    addMember(communityId, "carol", "Carol");
    const fields = await setupFields(communityId);
    await enable(communityId, fields.sober.id);
    await saveDate(communityId, "alice", fields.sober.id, value);
    return { communityId, aliceId, ...fields };
  }
  return {
    app, cookie, base, profile, memberId, createCommunity, addMember, setupFields, putCelebrations, enable, setSwitch, setFeature, chooseField, consent, saveDate,
    pageText, page, cards, changes, unread, celebrating, accountId,
  };
}

it("posts a celebration only for a member who consented, never from a shared date alone, and posts it once", heavy, async () => {
  const { app, celebrating, consent, saveDate, cards, page, pageText, unread, changes } = await openScenario();
  try {
    const { communityId, aliceId, sober } = await celebrating("Consent");
    // The date is even shared with the whole community, and still nothing posts without consent.
    await saveDate(communityId, "alice", sober.id, weekAgo, true);
    expect(app.publishDueScheduledPosts(noon)).toBe(0);
    expect(await cards(communityId)).toEqual([]);
    expect(await page(communityId, "owner")).toMatchObject({ items: [], feedHead: 0, changeCursor: 0 });

    await consent(communityId, "alice", sober.id, true);
    expect(app.publishDueScheduledPosts(noon)).toBe(1);
    for (const person of ["owner", "alice", "bob"] as const) {
      const [card, ...rest] = await cards(communityId, person);
      expect(rest).toEqual([]);
      expect(card).toMatchObject({
        sequence: 1, version: 1, body: null, author: { id: aliceId, displayName: "Dana" }, isOwn: false, edited: false, removed: false, quote: null,
        meetup: null, thread: null, photo: null, pinned: false, pinRevision: 0, reactions: [], reactionRevision: 0, mentions: [], mentionsYou: false,
        notice: { kind: "celebration", milestone: { unit: "week", count: 1 }, fieldName: "Sober Date" },
      });
    }
    // The date itself is never sent, to the celebrated member or anyone else.
    for (const person of ["owner", "alice"] as const) expect(await pageText(communityId, person)).not.toContain(weekAgo);
    expect(JSON.stringify(await changes(communityId, "owner", 0))).not.toContain(weekAgo);
    expect((await changes(communityId, "owner", 0)).changes.map(({ kind }) => kind)).toEqual(["created"]);

    // Publishing again, even a day later in the same celebration day, posts nothing more.
    expect(app.publishDueScheduledPosts(noon)).toBe(0);
    expect(app.publishDueScheduledPosts(at("2041-03-11T08:00:00Z"))).toBe(0);
    expect(await cards(communityId)).toHaveLength(1);
    expect(await unread(communityId, "bob")).toEqual({ announcements: 0, community: 0 });
    expect(app.db.select().from(chatCelebration).all()).toMatchObject([{ memberId: aliceId, startDate: weekAgo, day: "2041-03-10", unit: "week", count: 1 }]);
  } finally {
    await app.close();
  }
});

it("stops when consent is withdrawn, even after it became due and before it posted, and keeps the posts already made", heavy, async () => {
  const { app, celebrating, consent, saveDate, cards } = await openScenario();
  try {
    const { communityId, sober } = await celebrating("Withdrawn");
    await consent(communityId, "alice", sober.id, true);
    // It is due now; withdrawing before anything publishes posts nothing, now or later the same day.
    await consent(communityId, "alice", sober.id, false);
    expect(app.publishDueScheduledPosts(noon)).toBe(0);
    expect(app.publishDueScheduledPosts(at("2041-03-11T07:00:00Z"))).toBe(0);
    expect(await cards(communityId)).toEqual([]);

    // Consenting again the same day posts it, and withdrawing afterwards leaves the card and posts no more.
    await consent(communityId, "alice", sober.id, true);
    expect(app.publishDueScheduledPosts(noon)).toBe(1);
    await consent(communityId, "alice", sober.id, false);
    expect(await cards(communityId)).toHaveLength(1);
    await saveDate(communityId, "alice", sober.id, "2041-03-02");
    expect(app.publishDueScheduledPosts(at("2041-03-16T12:00:00Z"))).toBe(0);
    expect(await cards(communityId)).toHaveLength(1);
  } finally {
    await app.close();
  }
});

it("posts nothing while celebrations are off, including when turned off just before posting, and posts when they come back that day", heavy, async () => {
  const { app, celebrating, consent, setSwitch, cards } = await openScenario();
  try {
    const { communityId, sober } = await celebrating("Switch");
    await consent(communityId, "alice", sober.id, true);
    await setSwitch(communityId, "off", sober.id);
    expect(app.publishDueScheduledPosts(noon)).toBe(0);
    expect(await cards(communityId)).toEqual([]);
    // The consent was kept, so turning the switch on again posts what is still due this celebration day.
    await setSwitch(communityId, "on", sober.id);
    expect(app.publishDueScheduledPosts(at("2041-03-11T08:30:00Z"))).toBe(1);
    expect(await cards(communityId)).toHaveLength(1);
  } finally {
    await app.close();
  }
});

it("hides cards already posted while Celebrations is off, keeps the field and every consent, and shows them again with it", heavy, async () => {
  const { app, celebrating, consent, cards, changes, setFeature, profile, cookie } = await openScenario();
  try {
    const { communityId, sober } = await celebrating("Hidden cards");
    const other = await celebrating("Still celebrating");
    await consent(communityId, "alice", sober.id, true);
    await consent(other.communityId, "alice", other.sober.id, true);
    expect(app.publishDueScheduledPosts(noon)).toBe(2);
    const [card] = await cards(communityId);
    await setFeature(communityId, "off");
    expect(await cards(communityId)).toEqual([]);
    expect(JSON.stringify(await changes(communityId, "owner", 0))).not.toContain(card?.id ?? "missing");
    // Reacting to a hidden card finds nothing.
    const react = await app.request(`/api/communities/${communityId}/chat/community/messages/${card?.id ?? ""}/reactions`, {
      method: "PUT", cookie: cookie("bob"), json: { emoji: "like", active: true, operationKey: randomUUID() },
    });
    expect(react.status).toBe(404);
    // The member's consent is kept but not offered, and cannot be changed while off.
    const self = selfProfileDatesSchema.parse(await (await app.request(profile(communityId) + "/me", { cookie: cookie("alice") })).json());
    expect(self.celebration).toBeNull();
    const withdraw = await app.request(profile(communityId) + `/me/${sober.id}/celebration`, { method: "PUT", cookie: cookie("alice"), json: { consent: false } });
    expect(withdraw.status).toBe(404);
    // The neighbour that shares Alice is untouched.
    expect(await cards(other.communityId)).toHaveLength(1);
    await setFeature(communityId, "on");
    expect((await cards(communityId)).map(({ id }) => id)).toEqual([card?.id]);
    expect(selfProfileDatesSchema.parse(await (await app.request(profile(communityId) + "/me", { cookie: cookie("alice") })).json()).celebration)
      .toEqual({ fieldId: sober.id, consent: true });
  } finally {
    await app.close();
  }
});

it("settles a celebration that comes due while Chat is off, so it never posts then or after", heavy, async () => {
  const { app, celebrating, consent, cards, cookie } = await openScenario();
  const setChat = async (communityId: string, mode: "on" | "off") => {
    const response = await app.request(`/api/communities/${communityId}/features/chat`, {
      method: "PATCH", cookie: cookie("owner"), json: { mode, expectedMode: mode === "on" ? "off" : "on" },
    });
    expect(response.status).toBe(200);
  };
  const posted = (communityId: string) => app.db.select().from(chatCelebration).where(eq(chatCelebration.communityId, communityId)).all();
  try {
    const { communityId, aliceId, sober } = await celebrating("Chat off");
    const other = await celebrating("Chat on");
    await consent(communityId, "alice", sober.id, true);
    await consent(other.communityId, "alice", other.sober.id, true);
    await setChat(communityId, "off");
    // Only the community with Chat on posts.
    expect(app.publishDueScheduledPosts(noon)).toBe(1);
    expect(posted(communityId)).toEqual([]);
    expect(await cards(other.communityId)).toHaveLength(1);
    expect(app.db.select().from(profileDateCelebration).where(eq(profileDateCelebration.communityId, communityId)).all())
      .toEqual([{ communityId, membershipId: aliceId, fieldId: sober.id, startDate: weekAgo, day: "2041-03-10", unit: "week", count: 1 }]);
    await setChat(communityId, "on");
    expect(app.publishDueScheduledPosts(noon)).toBe(0);
    expect(app.publishDueScheduledPosts(at("2041-03-11T08:30:00Z"))).toBe(0);
    expect(await cards(communityId)).toEqual([]);
    expect(posted(communityId)).toEqual([]);
  } finally {
    await app.close();
  }
});

it("celebrates nobody when the celebrated field changes or is archived", heavy, async () => {
  const { app, celebrating, consent, setSwitch, saveDate, cards, enable, page } = await openScenario();
  try {
    const first = await celebrating("Field changed");
    await consent(first.communityId, "alice", first.sober.id, true);
    await saveDate(first.communityId, "alice", first.anniversary.id, weekAgo);
    await enable(first.communityId, first.anniversary.id);
    expect(app.publishDueScheduledPosts(noon)).toBe(0);
    // Choosing the first field again celebrates nobody until each member consents again.
    await setSwitch(first.communityId, "on", first.sober.id);
    expect(app.publishDueScheduledPosts(noon)).toBe(0);
    expect(await cards(first.communityId)).toEqual([]);
    await consent(first.communityId, "alice", first.sober.id, true);
    expect(app.publishDueScheduledPosts(noon)).toBe(1);

    const second = await celebrating("Field archived");
    await consent(second.communityId, "alice", second.sober.id, true);
    await second.layout([second.sober.id]);
    expect(app.publishDueScheduledPosts(noon)).toBe(0);
    expect(await page(second.communityId, "owner")).toMatchObject({ items: [] });
    // Un-archiving does not bring celebrations back.
    await second.layout();
    expect(app.publishDueScheduledPosts(noon)).toBe(0);
  } finally {
    await app.close();
  }
});

it("does not celebrate a suspended or removed member, and celebrates a reinstated one if consent stands", heavy, async () => {
  const { app, celebrating, consent, cards } = await openScenario();
  try {
    const { communityId, aliceId, sober } = await celebrating("Access");
    await consent(communityId, "alice", sober.id, true);
    app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, aliceId)).run();
    expect(app.publishDueScheduledPosts(noon)).toBe(0);
    app.db.update(membership).set({ status: "active" }).where(eq(membership.id, aliceId)).run();
    expect(app.publishDueScheduledPosts(at("2041-03-11T08:00:00Z"))).toBe(1);
    expect(await cards(communityId)).toHaveLength(1);

    const removed = await celebrating("Removed");
    await consent(removed.communityId, "alice", removed.sober.id, true);
    app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, removed.aliceId)).run();
    expect(app.publishDueScheduledPosts(noon)).toBe(0);
    expect(await cards(removed.communityId)).toEqual([]);
  } finally {
    await app.close();
  }
});

it("celebrates again after a date reset, and posts at most one card a day however often the date is edited", heavy, async () => {
  const { app, celebrating, consent, saveDate, cards } = await openScenario();
  try {
    const { communityId, aliceId, sober } = await celebrating("Resets");
    await consent(communityId, "alice", sober.id, true);
    expect(app.publishDueScheduledPosts(noon)).toBe(1);

    // Editing to a date whose month milestone is also today posts nothing more that day.
    await saveDate(communityId, "alice", sober.id, "2041-02-10");
    expect(app.publishDueScheduledPosts(noon)).toBe(0);
    await saveDate(communityId, "alice", sober.id, "2041-03-03");
    expect(app.publishDueScheduledPosts(noon)).toBe(0);
    expect(await cards(communityId)).toHaveLength(1);

    // A reset is a new starting date, so a week later is celebrated again from it.
    await saveDate(communityId, "alice", sober.id, "2041-03-10");
    expect(app.publishDueScheduledPosts(at("2041-03-17T10:00:00Z"))).toBe(1);
    expect((await cards(communityId)).map(({ notice }) => notice)).toEqual([
      { kind: "celebration", milestone: { unit: "week", count: 1 }, fieldName: "Sober Date" },
      { kind: "celebration", milestone: { unit: "week", count: 1 }, fieldName: "Sober Date" },
    ]);
    expect(app.db.select({ startDate: chatCelebration.startDate, day: chatCelebration.day }).from(chatCelebration).where(eq(chatCelebration.memberId, aliceId)).all())
      .toEqual([{ startDate: "2041-03-03", day: "2041-03-10" }, { startDate: "2041-03-10", day: "2041-03-17" }]);
    // The database holds the same limits itself.
    const [first] = app.db.select().from(chatCelebration).where(eq(chatCelebration.day, "2041-03-10")).all();
    if (!first) throw new Error("Missing celebration row");
    expect(() => app.db.insert(chatCelebration).values({ ...first, messageId: randomUUID(), startDate: "2041-02-10", unit: "month", count: 1 }).run()).toThrow();
    expect(() => app.db.insert(chatCelebration).values({ ...first, messageId: randomUUID(), day: "2041-03-11" }).run()).toThrow();
  } finally {
    await app.close();
  }
});

it("starts the celebration day at 9:00 in the community's time zone", heavy, async () => {
  const { app, celebrating, consent } = await openScenario();
  try {
    const auckland = await celebrating("Auckland");
    app.db.update(community).set({ timeZone: "Pacific/Auckland" }).where(eq(community.id, auckland.communityId)).run();
    const utc = await celebrating("Greenwich");
    for (const { communityId, sober } of [auckland, utc]) await consent(communityId, "alice", sober.id, true);

    // 08:59 in Auckland on March 10 is still March 9, whose milestone this is not; Greenwich is on March 9 as well.
    expect(app.publishDueScheduledPosts(at("2041-03-09T19:59:59Z"))).toBe(0);
    // 09:00 in Auckland is the start of March 10, week one from March 3. Greenwich is still on March 9.
    expect(app.publishDueScheduledPosts(at("2041-03-09T20:00:00Z"))).toBe(1);
    expect(app.db.select().from(chatCelebration).where(eq(chatCelebration.communityId, auckland.communityId)).all()).toHaveLength(1);
    expect(app.db.select().from(chatCelebration).where(eq(chatCelebration.communityId, utc.communityId)).all()).toEqual([]);
    expect(app.publishDueScheduledPosts(at("2041-03-10T09:00:00Z"))).toBe(1);
    expect(app.db.select().from(chatCelebration).where(eq(chatCelebration.communityId, utc.communityId)).all()).toHaveLength(1);
  } finally {
    await app.close();
  }
});

it("is not stopped by a community whose time zone cannot be read", heavy, async () => {
  const { app, celebrating, consent, cards } = await openScenario();
  try {
    const broken = await celebrating("Broken zone");
    const fine = await celebrating("Fine zone");
    for (const { communityId, sober } of [broken, fine]) await consent(communityId, "alice", sober.id, true);
    app.db.update(community).set({ timeZone: "Not/AZone" }).where(eq(community.id, broken.communityId)).run();

    expect(() => app.celebrationPosts().nextDueAt(app.db, noon)).not.toThrow();
    expect(app.publishDueScheduledPosts(noon)).toBe(1);
    expect(await cards(fine.communityId)).toHaveLength(1);
    expect(await cards(broken.communityId)).toEqual([]);
    // The broken community is skipped quietly; the other still has its next 9:00 scheduled.
    expect(app.celebrationPosts().nextDueAt(app.db, noon)?.toISOString()).toBe("2041-03-10T13:00:00.000Z");
  } finally {
    await app.close();
  }
});

it("finds its next due time: now when something is due, otherwise the next 9:00 within the hour, and nothing when no community celebrates", heavy, async () => {
  const { app, celebrating, consent, createCommunity } = await openScenario();
  try {
    const posts = app.celebrationPosts();
    await createCommunity("Quiet community");
    expect(posts.nextDueAt(app.db, noon)).toBeUndefined();

    const { communityId, sober } = await celebrating("Due times");
    // On, but nobody consented: the next 9:00 is a day away, so the hour cap applies.
    expect(posts.nextDueAt(app.db, noon)?.toISOString()).toBe("2041-03-10T13:00:00.000Z");
    expect(posts.nextDueAt(app.db, at("2041-03-10T08:30:00Z"))?.toISOString()).toBe("2041-03-10T09:00:00.000Z");

    await consent(communityId, "alice", sober.id, true);
    expect(posts.nextDueAt(app.db, noon)).toEqual(noon);
    expect(app.publishDueScheduledPosts(noon)).toBe(1);
    const next = posts.nextDueAt(app.db, noon);
    expect(next && next.getTime() > noon.getTime()).toBe(true);
    expect(next?.toISOString()).toBe("2041-03-10T13:00:00.000Z");
    // The zone moves the 9:00 along with it.
    app.db.update(community).set({ timeZone: "Asia/Kolkata" }).where(eq(community.id, communityId)).run();
    expect(posts.nextDueAt(app.db, at("2041-03-10T03:00:00Z"))?.toISOString()).toBe("2041-03-10T03:30:00.000Z");
  } finally {
    await app.close();
  }
});

it("posts overdue celebrations once when the API starts", heavy, async () => {
  const { app, celebrating, consent, cards, memberId } = await openScenario();
  try {
    const { communityId, sober } = await celebrating("Restart");
    await consent(communityId, "alice", sober.id, true);
    expect(await cards(communityId)).toEqual([]);
    // Pretend the API was down on the day: the date's milestone is today by the real clock, and nothing signalled it.
    const day = new Date(Date.now() - 9 * 3_600_000);
    const week = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() - 7)).toISOString().slice(0, 10);
    app.db.update(profileDateEntry).set({ value: week }).where(eq(profileDateEntry.membershipId, memberId(communityId, "alice"))).run();
    expect(await cards(communityId)).toEqual([]);
    await app.restart();
    expect(await cards(communityId)).toHaveLength(1);
    await app.restart();
    expect(await cards(communityId)).toHaveLength(1);
  } finally {
    await app.close();
  }
});

it("posts from its own timer after a consent, a date, or the switch is saved over HTTP, without a manual publish", heavy, async () => {
  const { app, createCommunity, addMember, setupFields, enable, setFeature, consent, saveDate, cards } = await openScenario();
  try {
    // A milestone that is today by the real clock: a week after a date seven days into the celebration day.
    const day = new Date(Date.now() - 9 * 3_600_000);
    const week = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() - 7)).toISOString().slice(0, 10);
    const communityId = await createCommunity("Live");
    addMember(communityId, "alice", "Dana");
    addMember(communityId, "bob", "Bob");
    const { sober } = await setupFields(communityId);
    await saveDate(communityId, "alice", sober.id, week);
    await enable(communityId, sober.id);
    await consent(communityId, "alice", sober.id, true);
    await vi.waitFor(async () => { expect(await cards(communityId)).toHaveLength(1); }, { timeout: 5_000, interval: 25 });

    // The date saved after the consent posts too.
    const second = await createCommunity("Live date");
    addMember(second, "bob", "Bob");
    const fields = await setupFields(second);
    await enable(second, fields.sober.id);
    await consent(second, "bob", fields.sober.id, true);
    expect(await cards(second)).toEqual([]);
    await saveDate(second, "bob", fields.sober.id, week);
    await vi.waitFor(async () => { expect(await cards(second)).toHaveLength(1); }, { timeout: 5_000, interval: 25 });

    // And the owner turning the switch on posts what was waiting.
    const third = await createCommunity("Live switch");
    addMember(third, "carol", "Carol");
    const more = await setupFields(third);
    await enable(third, more.sober.id);
    await consent(third, "carol", more.sober.id, true);
    await setFeature(third, "off");
    await saveDate(third, "carol", more.sober.id, week);
    expect(await cards(third)).toEqual([]);
    await setFeature(third, "on");
    await vi.waitFor(async () => { expect(await cards(third)).toHaveLength(1); }, { timeout: 5_000, interval: 25 });
  } finally {
    await app.close();
  }
});

it("keeps celebrations out of unread counts, the dashboard, search, pins, reports, and arrival sounds", heavy, async () => {
  const { app, cookie, base, celebrating, consent, page, unread } = await openScenario();
  try {
    const { communityId, sober } = await celebrating("Quiet cards");
    const stream = await app.request(`/api/communities/${communityId}/chat-arrivals`, { cookie: cookie("bob") });
    const reader = stream.body?.getReader();
    if (!reader) throw new Error("Expected an arrivals stream");
    const decoder = new TextDecoder();
    // One read stays in flight across timeouts, so a chunk that arrives after one is never lost.
    let pending: Promise<ReadableStreamReadResult<Uint8Array>> | undefined;
    const next = async (timeout: number): Promise<ChatArrival | "timeout"> => {
      pending ??= reader.read();
      const result = await Promise.race([pending, new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), timeout))]);
      if (result === "timeout" || result.done) return "timeout";
      pending = undefined;
      const data = decoder.decode(result.value).split("\n").find((line) => line.startsWith("data: "));
      return data ? chatArrivalSchema.parse(JSON.parse(data.slice("data: ".length))) : next(timeout);
    };
    expect(await next(2_000)).toEqual({ messageId: null });

    await consent(communityId, "alice", sober.id, true);
    expect(app.publishDueScheduledPosts(noon)).toBe(1);
    expect(await next(400)).toBe("timeout");

    for (const person of ["owner", "bob", "carol", "alice"] as const) {
      expect(await unread(communityId, person)).toEqual({ announcements: 0, community: 0 });
      expect(await page(communityId, person)).toMatchObject({ unreadCount: 0, firstUnreadSequence: null, readSequence: 0 });
      expect(communitiesDashboardSchema.parse(await (await app.request("/api/me/communities/dashboard", { cookie: cookie(person) })).json()).unreadCommunityChat).toEqual([]);
      expect(await (await app.request("/api/me/communities/overview", { cookie: cookie(person) })).json())
        .toEqual([expect.objectContaining({ communityId, unread: 0 })]);
    }
    for (const q of ["Celebrating", "Dana", "Sober"]) {
      expect(chatSearchPageSchema.parse(await (await app.request(`/api/communities/${communityId}/chat/search?q=${q}`, { cookie: cookie("bob") })).json()).items).toEqual([]);
    }
    expect(chatPinsPageSchema.parse(await (await app.request(base(communityId) + "/pins", { cookie: cookie("bob") })).json()).items).toEqual([]);

    // A real message after it is the only unread entry and the only arrival.
    const sent = await app.request(base(communityId) + "/messages", { cookie: cookie("carol"), headers: { "idempotency-key": randomUUID() }, json: { body: "Hello" } });
    expect(sent.status).toBe(201);
    const message = chatMessageSchema.parse(await sent.json());
    expect(await next(2_000)).toEqual({ messageId: message.id });
    expect(await unread(communityId, "bob")).toEqual({ announcements: 0, community: 1 });
    expect(await page(communityId, "bob")).toMatchObject({ unreadCount: 1, firstUnreadSequence: 2 });
    await reader.cancel();
  } finally {
    await app.close();
  }
});

async function postedCard(scenario: Awaited<ReturnType<typeof openScenario>>, name: string) {
  const celebration = await scenario.celebrating(name);
  await scenario.consent(celebration.communityId, "alice", celebration.sober.id, true);
  expect(scenario.app.publishDueScheduledPosts(noon)).toBe(1);
  const [card] = await scenario.cards(celebration.communityId);
  if (!card) throw new Error("Missing celebration");
  return { ...celebration, card };
}

it("lets members react to a celebration and reply to it, quoting its text, and tells live clients", heavy, async () => {
  const scenario = await openScenario();
  const { app, cookie, base, page, changes } = scenario;
  try {
    const { communityId, card, aliceId } = await postedCard(scenario, "Reactions");
    const target = base(communityId) + `/messages/${card.id}`;
    const react = (person: Person, emoji: string, active = true) => app.request(target + "/reactions", {
      method: "PUT", cookie: cookie(person), json: { emoji, active, operationKey: randomUUID() },
    });
    const before = (await page(communityId, "owner")).changeCursor;
    // Anyone reacts, the celebrated member included.
    for (const [person, emoji] of [["bob", "celebrate"], ["carol", "celebrate"], ["alice", "love"]] as const) {
      const response = await react(person, emoji);
      expect(response.status, person).toBe(200);
    }
    const reacted = chatMessageSchema.parse(await (await react("bob", "like")).json());
    expect(reacted).toMatchObject({
      id: card.id, reactionRevision: 4, body: null, pinned: false, isOwn: false, author: { displayName: "Dana" },
      notice: { kind: "celebration", milestone: { unit: "week", count: 1 }, fieldName: "Sober Date" },
    });
    expect(reacted.reactions).toEqual(expect.arrayContaining([
      { emoji: "celebrate", count: 2, isOwn: true }, { emoji: "love", count: 1, isOwn: false }, { emoji: "like", count: 1, isOwn: true },
    ]));
    const [seen] = await scenario.cards(communityId, "alice");
    expect(seen?.reactions).toContainEqual({ emoji: "love", count: 1, isOwn: true });
    expect((await changes(communityId, "owner", before)).changes.map(({ kind, message }) => [kind, message.id])).toEqual(
      [["reaction-updated", card.id], ["reaction-updated", card.id], ["reaction-updated", card.id], ["reaction-updated", card.id]],
    );
    expect((await react("bob", "like", false)).status).toBe(200);

    // A reply quotes "Celebrating Dana: 1 week", and follows the milestone's current wording.
    const reply = await app.request(base(communityId) + "/messages", {
      cookie: cookie("carol"), headers: { "idempotency-key": randomUUID() }, json: { body: "Congratulations!", quoteMessageId: card.id },
    });
    expect(reply.status).toBe(201);
    expect(chatMessageSchema.parse(await reply.json()).quote).toEqual({
      messageId: card.id, version: 1, body: "Celebrating Dana: " + celebrationMilestoneLabel({ unit: "week", count: 1 }), edited: false, unavailable: false,
    });
    // The card shows the member's current name, and the quote follows.
    app.db.update(membership).set({ displayName: "Dana Renamed" }).where(eq(membership.id, aliceId)).run();
    const latest = (await page(communityId, "bob")).items;
    expect(latest.map(({ notice, author }) => [notice?.kind ?? "message", author?.displayName])).toEqual([["celebration", "Dana Renamed"], ["message", "Carol"]]);
    expect(latest[1]?.quote?.body).toBe("Celebrating Dana Renamed: 1 week");
  } finally {
    await app.close();
  }
});

it("never edits, removes, pins, or reports a celebration, even for the member celebrated or the owner", heavy, async () => {
  const scenario = await openScenario();
  const { app, cookie, base, page, changes } = scenario;
  try {
    const { communityId, card } = await postedCard(scenario, "Locked");
    const target = base(communityId) + `/messages/${card.id}`;
    const head = (await page(communityId, "owner")).changeCursor;
    for (const person of ["alice", "owner", "bob"] as const) {
      const as = { cookie: cookie(person) };
      expect((await app.request(target, { ...as, method: "PATCH", json: { body: "Edit", expectedVersion: 1, operationKey: randomUUID() } })).status, person).toBe(404);
      expect((await app.request(target, { ...as, method: "DELETE", json: { expectedVersion: 1, operationKey: randomUUID(), reason: "No" } })).status, person).toBe(404);
      expect((await app.request(target + "/pin", { ...as, method: "PUT", json: { pinned: true, operationKey: randomUUID() } })).status, person).toBe(404);
      expect((await app.request(target + "/report-preview", as)).status, person).toBe(404);
      expect((await app.request(target + "/reports", { ...as, headers: { "idempotency-key": randomUUID() }, json: { expectedMessageVersion: 1 } })).status, person).toBe(404);
    }
    expect(app.db.select({ version: chatMessage.version, removedAt: chatMessage.removedAt, pinnedAt: chatMessage.pinnedAt }).from(chatMessage).where(eq(chatMessage.id, card.id)).get())
      .toEqual({ version: 1, removedAt: null, pinnedAt: null });
    expect((await changes(communityId, "owner", head)).changes).toEqual([]);
  } finally {
    await app.close();
  }
});

it("keeps celebrations inside their community", heavy, async () => {
  const scenario = await openScenario();
  const { app, cookie, base, createCommunity, addMember, setupFields, enable, consent, saveDate, page, pageText } = scenario;
  try {
    const { communityId, card } = await postedCard(scenario, "Home community");
    const elsewhere = await createCommunity("Elsewhere", "outsider");
    addMember(elsewhere, "alice", "Alice elsewhere");
    const fields = await setupFields(elsewhere, "outsider");
    await enable(elsewhere, fields.sober.id, "outsider");
    await saveDate(elsewhere, "alice", fields.sober.id, weekAgo);
    await consent(elsewhere, "alice", fields.sober.id, true);
    expect(app.publishDueScheduledPosts(noon)).toBe(1);
    const [foreign] = (await page(elsewhere, "outsider")).items;
    expect(foreign?.notice).toMatchObject({ kind: "celebration", fieldName: "Sober Date" });
    expect(foreign?.author?.displayName).toBe("Alice elsewhere");

    // Each feed shows only its own card, and the other's id is unknown through it.
    expect((await page(communityId, "owner")).items.map(({ id }) => id)).toEqual([card.id]);
    expect(await pageText(communityId, "owner")).not.toContain("Alice elsewhere");
    expect((await app.request(base(elsewhere) + `/messages/${card.id}/reactions`, {
      method: "PUT", cookie: cookie("outsider"), json: { emoji: "like", active: true, operationKey: randomUUID() },
    })).status).toBe(404);
    expect((await app.request(base(communityId) + "/messages", {
      cookie: cookie("bob"), headers: { "idempotency-key": randomUUID() }, json: { body: "Quoting", quoteMessageId: foreign?.id },
    })).status).toBe(404);
    expect((await app.request(base(communityId) + `/messages?around=${foreign?.id}`, { cookie: cookie("owner") })).status).toBe(404);
    // A member of neither community cannot read or react.
    expect((await app.request(base(communityId) + "/messages", { cookie: cookie("outsider") })).status).toBe(404);
  } finally {
    await app.close();
  }
});

it("serves the card to each reader as the same entry, with no mention or quote", heavy, async () => {
  const scenario = await openScenario();
  try {
    const { communityId, card } = await postedCard(scenario, "Same card");
    const seen: ChatMessage[] = [];
    for (const person of ["owner", "alice", "bob"] as const) {
      const [item] = await scenario.cards(communityId, person);
      if (!item) throw new Error("Missing card for " + person);
      seen.push(item);
    }
    expect(seen.map(({ id, isOwn, author }) => [id, isOwn, author?.displayName])).toEqual([[card.id, false, "Dana"], [card.id, false, "Dana"], [card.id, false, "Dana"]]);
    expect(scenario.app.db.select({ cardKind: chatMessage.cardKind, noticeKind: chatMessage.noticeKind, body: chatMessage.body }).from(chatMessage).where(eq(chatMessage.id, card.id)).get())
      .toEqual({ cardKind: "celebration", noticeKind: null, body: null });
    // The database only allows the shape a celebration has.
    expect(() => scenario.app.db.update(chatMessage).set({ body: "Words" }).where(eq(chatMessage.id, card.id)).run()).toThrow();
  } finally {
    await scenario.app.close();
  }
});
