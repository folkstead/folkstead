import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { chatMessageSchema, chatPhotosOffCode, chatPhotoUploadSchema } from "../../../../libs/contracts/src/chat.js";
import type { FeatureId } from "#contracts/features";
import { threadSchema } from "#discussions/contracts";
import { openDirectFixture } from "../testing/direct-messages.js";
import type { DirectFixture, DirectName } from "../testing/direct-messages.js";

// What a place's photo switch does to adding a photo, in Community Chat, Direct Messages, and Discussions, whether the owner
// turned it off or staff locked it. Only an active member of a community where the place itself is on is told photos are
// off; everyone else gets the answer they got before. The photo store and each place's own access rules are in
// photos-everywhere.spec.ts.
let f: DirectFixture;
let image: Uint8Array<ArrayBuffer>;
let conversationId = "";
let topicId = "";

beforeAll(async () => {
  f = await openDirectFixture("photos-off");
  image = new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 30, g: 120, b: 200 } } }).jpeg().toBuffer());
  conversationId = await f.between("alice", "bob");
  topicId = threadSchema.parse(await (await post(threadsOf(f.communityId), "alice", { title: "Photo switch", body: "Text" })).json()).id;
});
afterAll(async () => f?.close());

type PhotosFeature = Extract<FeatureId, "chat-photos" | "direct-message-photos" | "discussion-photos">;
type PlaceFeature = Extract<FeatureId, "chat" | "direct-messages" | "discussions">;
type Who = "owner" | "staff";

interface Place {
  name: string;
  photos: PhotosFeature;
  place: PlaceFeature;
  /** A member whose membership the specs suspend, and for Direct Messages a participant. */
  suspendee: DirectName;
  /** An active member who is not a participant of the place's conversation, for Direct Messages. */
  bystander?: DirectName;
  uploadUrl: (communityId: string) => string;
  /** Each way to send a post with a photo: a topic and a reply in Discussions. */
  sends: ((name: DirectName, photoId: string, communityId: string) => Promise<Response>)[];
  plain: (name: DirectName, communityId: string) => Promise<Response>;
  /** Sends a post with a photo while photos are on, and returns the URL of its photo. */
  seed: () => Promise<string>;
}

const threadsOf = (id: string) => `/api/communities/${id}/threads`;
const chatOf = (id: string) => `/api/communities/${id}/chat/community`;

// The three places. Everything refers to the fixture only when called, since the fixture opens after the table is read.
const placeTable: Place[] = [{
  name: "Community Chat",
  photos: "chat-photos",
  place: "chat",
  suspendee: "dave",
  uploadUrl: (id) => `${chatOf(id)}/photos`,
  sends: [(name, photoId, id) => post(`${chatOf(id)}/messages`, name, { body: "With a photo", photoId })],
  plain: (name, id) => post(`${chatOf(id)}/messages`, name, { body: "Text only" }),
  seed: async () => {
    const staged = await stage(`${chatOf(f.communityId)}/photos`, "alice");
    const sent = chatMessageSchema.parse(await (await post(`${chatOf(f.communityId)}/messages`, "alice", { body: "Seen", photoId: staged })).json());
    return `${chatOf(f.communityId)}/messages/${sent.id}/photo`;
  },
}, {
  name: "Direct Messages",
  photos: "direct-message-photos",
  place: "direct-messages",
  suspendee: "bob",
  bystander: "carol",
  uploadUrl: (id) => `${f.base(id)}/${conversationId}/photos`,
  sends: [(name, photoId, id) => f.send(name, conversationId, "With a photo", { photoId }, randomUUID(), id)],
  plain: (name, id) => f.send(name, conversationId, "Text only", {}, randomUUID(), id),
  seed: async () => {
    const staged = await stage(`${f.base()}/${conversationId}/photos`, "alice");
    const sent = await f.message(await f.send("alice", conversationId, "Seen", { photoId: staged }));
    return `${f.base()}/${conversationId}/messages/${sent.id}/photo`;
  },
}, {
  name: "Discussions",
  photos: "discussion-photos",
  place: "discussions",
  suspendee: "dave",
  uploadUrl: (id) => `${threadsOf(id)}/photos`,
  sends: [
    (name, photoId, id) => post(threadsOf(id), name, { title: "New topic", body: "With a photo", photoId }),
    (name, photoId, id) => post(`${threadsOf(id)}/${topicId}/replies`, name, { body: "With a photo", photoId }),
  ],
  plain: (name, id) => post(threadsOf(id), name, { title: "Text only", body: "Text" }),
  seed: async () => {
    const staged = await stage(`${threadsOf(f.communityId)}/photos`, "alice");
    const created = threadSchema.parse(await (await post(threadsOf(f.communityId), "alice", { title: "Seen", body: "", photoId: staged })).json());
    return `${threadsOf(f.communityId)}/${created.id}/photo`;
  },
}];
const placeRows = placeTable.map((place) => [place.name, place] as const);

function post(url: string, name: DirectName, json: object) {
  return f.app.request(url, { cookie: f.cookies[name], headers: { "idempotency-key": randomUUID() }, json });
}
function upload(url: string, name: DirectName) {
  return f.app.request(url, { cookie: f.cookies[name], body: image, headers: { "idempotency-key": randomUUID(), "content-type": "image/jpeg" } });
}
async function stage(url: string, name: DirectName) {
  const response = await upload(url, name);
  expect(response.status).toBe(201);
  return chatPhotoUploadSchema.parse(await response.json()).id;
}

// The owner's own choices and staff's locks, kept here so each change names what it replaces.
const chosen: Partial<Record<FeatureId, "on" | "off">> = {};
const locked: Partial<Record<FeatureId, "unavailable">> = {};

async function turnOff(who: Who, feature: FeatureId, off: boolean) {
  if (who === "owner") {
    const before = chosen[feature] ?? "on";
    const mode = off ? "off" : "on";
    const response = await f.app.request(`/api/communities/${f.communityId}/features/${feature}`, {
      method: "PATCH", cookie: f.cookies.owner, json: { mode, expectedMode: before },
    });
    expect(response.status).toBe(200);
    chosen[feature] = mode;
    return;
  }
  const before = { ...locked };
  if (off) locked[feature] = "unavailable";
  else delete locked[feature];
  const response = await f.app.request(`/api/staff/communities/${f.communityId}/access`, {
    method: "PATCH", cookie: f.cookies.staff, json: { plan: "standard", availability: { ...locked }, expected: { plan: "standard", availability: before } },
  });
  expect(response.status).toBe(200);
}

/** Runs `body` with the feature off the given way, and puts it back whatever happens. */
async function whileOff(who: Who, feature: FeatureId, run: () => Promise<void>) {
  await turnOff(who, feature, true);
  try {
    await run();
  } finally {
    await turnOff(who, feature, false);
  }
}

const errorBody = z.looseObject({ code: z.string().optional() });
async function answer(response: Response) {
  return [response.status, errorBody.parse(await response.json()).code] as const;
}

/** What `name` is told by every request that adds a photo to the place: the upload and each send. */
async function refusals(place: Place, name: DirectName, communityId: string) {
  const photoId = randomUUID();
  const answers = [await answer(await upload(place.uploadUrl(communityId), name))];
  for (const send of place.sends) answers.push(await answer(await send(name, photoId, communityId)));
  return answers;
}

const ways = [["off by the owner", "owner"], ["locked by staff", "staff"]] as const;

describe.each(ways)("while the photo switch is %s", (_title, who) => {
  describe.each(placeRows)("in %s", (_name, place) => {
    it("tells an active member photos are off, for an upload and for a send, and still saves a post without a photo", async () => {
      const staged = await stage(place.uploadUrl(f.communityId), "alice");
      await whileOff(who, place.photos, async () => {
        expect(await answer(await upload(place.uploadUrl(f.communityId), "alice"))).toEqual([404, chatPhotosOffCode]);
        for (const send of place.sends) expect(await answer(await send("alice", staged, f.communityId))).toEqual([404, chatPhotosOffCode]);
        expect((await place.plain("alice", f.communityId)).status).toBe(201);
      });
      // The photo staged before is still the member's own once photos return.
      expect((await place.sends[0]?.("alice", staged, f.communityId))?.status).toBe(201);
    });

    it("keeps the plain not-found of a photo for reading, and gives anyone who is not an active member the answer a missing community gives", async () => {
      const seen = await place.seed();
      const missing = randomUUID();
      const outsiders = ["other", "staff"] as const;
      const before = await Promise.all(outsiders.map((name) => refusals(place, name, f.communityId)));
      const bystanderBefore = place.bystander ? await refusals(place, place.bystander, f.communityId) : undefined;
      await whileOff(who, place.photos, async () => {
        const read = await f.app.request(seen, { cookie: f.cookies.alice });
        expect(await answer(read)).toEqual([404, "CHAT_PHOTO_NOT_FOUND"]);
        // Not a member of this community: an account with no membership, and one that belongs to another community only.
        for (const [index, name] of outsiders.entries()) {
          const answers = await refusals(place, name, f.communityId);
          expect(answers).toEqual(await refusals(place, name, missing));
          expect(answers).toEqual(before[index]);
          expect(answers.map(([, code]) => code)).not.toContain(chatPhotosOffCode);
        }
        // An active member who is not a participant of the conversation gets what they got with photos on, not the photos-off code.
        if (place.bystander) {
          const answers = await refusals(place, place.bystander, f.communityId);
          expect(answers).toEqual(bystanderBefore);
          expect(answers.map(([, code]) => code)).not.toContain(chatPhotosOffCode);
        }
        // A suspended or former member of this community.
        for (const status of ["suspended", "revoked"] as const) {
          f.setStatus(place.suspendee, status);
          try {
            const answers = await refusals(place, place.suspendee, f.communityId);
            expect(answers).toEqual(await refusals(place, place.suspendee, missing));
            expect(answers.map(([, code]) => code)).not.toContain(chatPhotosOffCode);
          } finally {
            f.setStatus(place.suspendee, "active");
          }
        }
      });
    });
  });
});

describe.each(placeRows)("in %s with the place itself off", (_name, place) => {
  // The place off, whatever the state of its photo switch, answers as it does with the photos on: a missing community.
  const states = [["on", undefined], ["off by the owner", "owner"], ["locked by staff", "staff"]] as const;
  it.each(ways.flatMap(([title, placeWho]) => states.map(([state, photosWho]) => [title, state, placeWho, photosWho] as const)))(
    "never says photos are off while the place is %s and its photos are %s", async (_title, _state, placeWho, photosWho) => {
      // The refusal comes before any photo is looked up, so a made-up photo stands for one staged earlier.
      const staged = randomUUID();
      const switchPhotos = async (body: () => Promise<void>) => photosWho ? whileOff(photosWho, place.photos, body) : body();
      await switchPhotos(() => whileOff(placeWho, place.place, async () => {
        expect(await answer(await upload(place.uploadUrl(f.communityId), "alice"))).toEqual([404, "CHAT_PHOTO_NOT_FOUND"]);
        for (const send of place.sends) expect(await answer(await send("alice", staged, f.communityId))).toEqual([404, "COMMUNITY_NOT_FOUND"]);
      }));
    },
  );
});
