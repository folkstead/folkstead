import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it } from "vitest";
import { z } from "zod";
import { chatPhotoHourlyLimit, chatReportDetailSchema, chatReportReceiptSchema } from "#chat/contracts";
import { chatMessageSchema, chatPageSchema, chatPhotosOffCode, chatPhotoUploadSchema } from "../../../../libs/contracts/src/chat.js";
import { replySchema, threadDetailSchema, threadPageSchema } from "#discussions/contracts";
import { directConversationListSchema, directMessagePageSchema } from "#direct-messages/contracts";
import { chatMessageReport, chatPhoto, chatReadPosition, directMessageReport } from "../db/schema.js";
import { openDirectFixture } from "../testing/direct-messages.js";
import type { DirectFixture, DirectName } from "../testing/direct-messages.js";

type Place = "community" | "announcements" | "direct" | "discussion";

let f: DirectFixture;
let threads: string;

beforeAll(async () => {
  f = await openDirectFixture("photos-everywhere");
  threads = `/api/communities/${f.communityId}/threads`;
});
afterAll(async () => f?.close());

const jpeg = (width = 40, height = 20) => sharp({ create: { width, height, channels: 3, background: { r: 30, g: 120, b: 200 } } }).jpeg().toBuffer();
const bytes = (data: Buffer) => new Uint8Array(data);
const code = (response: Response) => f.code(response);
const get = (name: DirectName, url: string) => f.app.request(url, { cookie: f.cookies[name] });
const chat = (feed: "community" | "announcements") => `/api/communities/${f.communityId}/chat/${feed}`;
const settings = (name: string) => `/api/communities/${f.communityId}/settings/${name}`;

function uploadTo(url: string, name: DirectName, data: Uint8Array<ArrayBuffer>, key: string = randomUUID()) {
  return f.app.request(url, { cookie: f.cookies[name], body: data, headers: { "idempotency-key": key, "content-type": "image/jpeg" } });
}
async function stage(url: string, name: DirectName) {
  const response = await uploadTo(url, name, bytes(await jpeg()));
  expect(response.status).toBe(201);
  return chatPhotoUploadSchema.parse(await response.json());
}
const directUpload = (conversationId: string) => f.base() + `/${conversationId}/photos`;
const directPhoto = (conversationId: string, messageId: string, id = f.communityId) => `${f.base(id)}/${conversationId}/messages/${messageId}/photo`;
const feedPhoto = (feed: "community" | "announcements", messageId: string) => chat(feed) + `/messages/${messageId}/photo`;
const topicPhoto = (threadId: string) => `${threads}/${threadId}/photo`;
const replyPhoto = (threadId: string, replyId: string) => `${threads}/${threadId}/replies/${replyId}/photo`;

async function sendFeed(feed: "community" | "announcements", name: DirectName, json: object) {
  return f.app.request(chat(feed) + "/messages", { cookie: f.cookies[name], headers: { "idempotency-key": randomUUID() }, json });
}
async function postThread(name: DirectName, json: object, key: string = randomUUID()) {
  return f.app.request(threads, { cookie: f.cookies[name], headers: { "idempotency-key": key }, json });
}
async function postReply(name: DirectName, threadId: string, json: object, key: string = randomUUID()) {
  return f.app.request(`${threads}/${threadId}/replies`, { cookie: f.cookies[name], headers: { "idempotency-key": key }, json });
}
async function expectImage(response: Response) {
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/webp");
  expect(response.headers.get("cache-control")).toContain("private");
  expect(response.headers.get("cache-control")).not.toContain("public");
  expect((await sharp(Buffer.from(await response.arrayBuffer())).metadata()).format).toBe("webp");
}
async function expectHidden(response: Response) {
  expect(response.status).toBe(404);
  expect(await code(response)).toBe("CHAT_PHOTO_NOT_FOUND");
}
async function expectPhotosOff(response: Response) {
  expect([response.status, await code(response)]).toEqual([404, chatPhotosOffCode]);
}
const featurePath = (name: string) => `/api/communities/${f.communityId}/features/${name}`;
async function setSwitch(name: "chat-photos" | "direct-message-photos" | "discussion-photos", value: "on" | "off", expected: "on" | "off") {
  const response = await f.app.request(featurePath(name), { cookie: f.cookies.owner, method: "PATCH", json: { mode: value, expectedMode: expected } });
  expect(response.status).toBe(200);
}
const idOf = async (response: Response) => z.object({ id: z.uuid() }).parse(await response.json()).id;
const fileOf = (photoId: string) => {
  const row = f.app.db.select().from(chatPhoto).where(eq(chatPhoto.id, photoId)).get();
  if (!row) throw new Error("Missing photo row");
  return { row, file: join(f.app.directory, "chat-photos", row.communityId, row.storageKey + ".webp") };
};

it("sends a photo alone or with a caption in a direct message and serves it to the two participants only", async () => {
  const id = await f.between("alice", "bob");
  const staged = await stage(directUpload(id), "alice");
  expect(fileOf(staged.id).row.place).toBe("direct");
  const alone = await f.message(await f.send("alice", id, "", { photoId: staged.id }));
  expect(alone).toMatchObject({ body: null, photo: { width: 40, height: 20 } });
  const captioned = await f.message(await f.send("bob", id, "Look at this", { photoId: (await stage(directUpload(id), "bob")).id }));
  expect(captioned).toMatchObject({ body: "Look at this", photo: { width: 40, height: 20 } });
  for (const name of ["alice", "bob"] as const) await expectImage(await get(name, directPhoto(id, alone.id)));
  for (const name of ["carol", "owner", "staff", "other"] as const) await expectHidden(await get(name, directPhoto(id, alone.id)));
  expect((await f.app.request(directPhoto(id, alone.id))).status).toBe(401);
  // Another conversation's id, a made-up message, and another community are all just missing.
  await expectHidden(await get("alice", directPhoto(await f.between("alice", "carol"), alone.id)));
  await expectHidden(await get("alice", directPhoto(id, randomUUID())));
  await expectHidden(await get("alice", directPhoto(id, alone.id, f.otherCommunityId)));
  // The page tells each participant a photo can be added, and quotes read Photo.
  const page = directMessagePageSchema.parse(await (await get("alice", f.base() + `/${id}/messages`)).json());
  expect(page.photosEnabled).toBe(true);
  const quoted = await f.message(await f.send("bob", id, "Nice", { quoteMessageId: alone.id }));
  expect(quoted.quote?.body).toBe("Photo");
  expect((await f.message(await f.send("alice", id, "Cheers", { quoteMessageId: captioned.id }))).quote?.body).toBe("Look at this");
});

it("refuses an upload in a direct message from a non-participant, a suspended or former member, and another community's member", async () => {
  const id = await f.between("alice", "carol");
  const data = bytes(await jpeg(8, 8));
  for (const name of ["bob", "owner", "other", "staff"] as const) await expectHidden(await uploadTo(directUpload(id), name, data));
  const sent = await f.message(await f.send("alice", id, "", { photoId: (await stage(directUpload(id), "alice")).id }));
  f.setStatus("carol", "suspended");
  await expectHidden(await get("carol", directPhoto(id, sent.id)));
  await expectHidden(await uploadTo(directUpload(id), "carol", data));
  f.setStatus("carol", "active");
  await expectImage(await get("carol", directPhoto(id, sent.id)));
  f.setStatus("carol", "revoked");
  await expectHidden(await get("carol", directPhoto(id, sent.id)));
  f.setStatus("carol", "active");
  // Alice is a member of the other community too, under another profile, and cannot read the photo from there.
  await expectHidden(await get("alice", directPhoto(id, sent.id, f.otherCommunityId)));
  expect((await uploadTo(directUpload(id).replace(f.communityId, f.otherCommunityId), "alice", data)).status).toBe(404);
});

it("deletes the file when a direct message with a photo is removed", async () => {
  const id = await f.between("bob", "dave");
  const staged = await stage(directUpload(id), "bob");
  const sent = await f.message(await f.send("bob", id, "", { photoId: staged.id }));
  const { file } = fileOf(staged.id);
  expect(existsSync(file)).toBe(true);
  const removed = await f.app.request(f.base() + `/${id}/messages/${sent.id}`, {
    cookie: f.cookies.bob, method: "DELETE", json: { expectedVersion: 1, operationKey: randomUUID() },
  });
  expect(removed.status).toBe(200);
  expect(await f.message(removed, 200)).toMatchObject({ removed: true, photo: null });
  expect(existsSync(file)).toBe(false);
  await expectHidden(await get("dave", directPhoto(id, sent.id)));
});

it("retries a direct message with a photo once and refuses a changed retry or a used photo", async () => {
  const id = await f.between("carol", "dave");
  const staged = await stage(directUpload(id), "carol");
  const key = randomUUID();
  const first = await f.message(await f.send("carol", id, "Once", { photoId: staged.id }, key));
  const again = await f.message(await f.send("carol", id, "Once", { photoId: staged.id }, key), 201);
  expect(again.id).toBe(first.id);
  const changed = await f.send("carol", id, "Once", { photoId: (await stage(directUpload(id), "carol")).id }, key);
  expect([changed.status, await code(changed)]).toEqual([409, "CREATE_OPERATION_CONFLICT"]);
  expect((await f.send("carol", id, "Twice", { photoId: staged.id })).status).toBe(404);
  expect((await f.send("carol", id, "")).status).toBe(400);
  expect((await f.send("dave", id, "stolen", { photoId: (await stage(directUpload(id), "carol")).id })).status).toBe(404);
});

it("lets only the owner upload and send a photo in Announcements, and shows it to readers within their history", async () => {
  const url = chat("announcements") + "/photos";
  await expectHidden(await uploadTo(url, "alice", bytes(await jpeg(8, 8))));
  const staged = await stage(url, "owner");
  expect(fileOf(staged.id).row.place).toBe("announcements");
  const alice = await stage(chat("community") + "/photos", "alice");
  expect((await sendFeed("announcements", "alice", { body: "mine", photoId: alice.id })).status).toBe(404);
  const sent = chatMessageSchema.parse(await (await sendFeed("announcements", "owner", { body: "News", photoId: staged.id })).json());
  expect(sent).toMatchObject({ body: "News", photo: { width: 40, height: 20 } });
  // A photo staged for Community Chat is not claimable in Announcements.
  const wrongPlace = await stage(chat("community") + "/photos", "owner");
  expect((await sendFeed("announcements", "owner", { body: "wrong", photoId: wrongPlace.id })).status).toBe(404);
  for (const name of ["alice", "owner"] as const) await expectImage(await get(name, feedPhoto("announcements", sent.id)));
  await expectHidden(await get("other", feedPhoto("announcements", sent.id)));
  await expectHidden(await get("alice", feedPhoto("community", sent.id)));
  const bare = chatMessageSchema.parse(await (await sendFeed("announcements", "owner", { photoId: (await stage(url, "owner")).id })).json());
  const quoted = chatMessageSchema.parse(await (await sendFeed("announcements", "owner", { body: "Re", quoteMessageId: bare.id })).json());
  expect(quoted.quote?.body).toBe("Photo");
  // Only people who can post there are offered the photo button.
  const pageFor = async (name: DirectName) => chatPageSchema.parse(await (await get(name, chat("announcements") + "/messages")).json()).photosEnabled;
  expect([await pageFor("owner"), await pageFor("alice")]).toEqual([true, false]);
  // A reader whose history starts after the message cannot load it.
  const aliceMember = f.member("alice");
  const position = { communityId: f.communityId, feed: "announcements" as const, memberId: aliceMember.id, sequence: 0, updatedAt: new Date() };
  f.app.db.insert(chatReadPosition).values({ ...position, historyFloor: sent.sequence }).onConflictDoUpdate({
    target: [chatReadPosition.communityId, chatReadPosition.feed, chatReadPosition.memberId], set: { historyFloor: sent.sequence },
  }).run();
  await expectHidden(await get("alice", feedPhoto("announcements", sent.id)));
  await expectImage(await get("owner", feedPhoto("announcements", sent.id)));
  f.app.db.update(chatReadPosition).set({ historyFloor: null }).where(and(eq(chatReadPosition.memberId, aliceMember.id), eq(chatReadPosition.feed, "announcements"))).run();
  // Removing it deletes the file.
  const { file } = fileOf(staged.id);
  expect(existsSync(file)).toBe(true);
  const removed = await f.app.request(chat("announcements") + `/messages/${sent.id}`, {
    cookie: f.cookies.owner, method: "DELETE", json: { expectedVersion: 1, operationKey: randomUUID() },
  });
  expect(removed.status).toBe(200);
  expect(existsSync(file)).toBe(false);
});

it("posts a photo on a Discussion topic and on a reply, readable by active members only", async () => {
  const upload = threads + "/photos";
  const topicPhotoStage = await stage(upload, "alice");
  expect(fileOf(topicPhotoStage.id).row.place).toBe("discussion");
  const created = await postThread("alice", { title: "Garden day", body: "", photoId: topicPhotoStage.id });
  expect(created.status).toBe(201);
  const topic = threadDetailSchema.parse({ ...(await created.json()), canSetOutcome: true, outcome: null, photosEnabled: true });
  expect(topic).toMatchObject({ body: "", photo: { width: 40, height: 20 } });
  const withCaption = await postThread("bob", { title: "Captioned", body: "See the beds", photoId: (await stage(upload, "bob")).id });
  expect(withCaption.status).toBe(201);
  const replyStage = await stage(upload, "bob");
  const replied = await postReply("bob", topic.id, { body: "", photoId: replyStage.id });
  expect(replied.status).toBe(201);
  const reply = replySchema.parse(await replied.json());
  expect(reply).toMatchObject({ body: "", photo: { width: 40, height: 20 } });
  const captioned = replySchema.parse(await (await postReply("carol", topic.id, { body: "Lovely", photoId: (await stage(upload, "carol")).id })).json());
  expect(captioned.body).toBe("Lovely");
  for (const name of ["alice", "dave", "owner"] as const) {
    await expectImage(await get(name, topicPhoto(topic.id)));
    await expectImage(await get(name, replyPhoto(topic.id, reply.id)));
  }
  // Reads and the list show the sizes.
  const detail = threadDetailSchema.parse(await (await get("dave", `${threads}/${topic.id}`)).json());
  expect(detail).toMatchObject({ photo: { width: 40, height: 20 }, photosEnabled: true });
  const page = threadPageSchema.parse(await (await get("dave", threads)).json());
  expect(page.photosEnabled).toBe(true);
  expect(page.items.find((item) => item.id === topic.id)?.photo).toMatchObject({ width: 40, height: 20 });
  // Not found for a missing topic or reply, a reply under the wrong topic, another community, and non-members.
  const other = threadDetailSchema.parse({ ...(await (await postThread("carol", { title: "Another", body: "Text" })).json()), canSetOutcome: true, outcome: null, photosEnabled: true });
  await expectHidden(await get("alice", topicPhoto(randomUUID())));
  await expectHidden(await get("alice", replyPhoto(topic.id, randomUUID())));
  await expectHidden(await get("alice", replyPhoto(other.id, reply.id)));
  await expectHidden(await get("alice", topicPhoto(other.id)));
  await expectHidden(await get("other", topicPhoto(topic.id)));
  await expectHidden(await get("alice", `/api/communities/${f.otherCommunityId}/threads/${topic.id}/photo`));
  expect((await f.app.request(topicPhoto(topic.id))).status).toBe(401);
  await expectHidden(await uploadTo(upload, "other", bytes(await jpeg(8, 8))));
  f.setStatus("dave", "suspended");
  await expectHidden(await get("dave", topicPhoto(topic.id)));
  await expectHidden(await uploadTo(upload, "dave", bytes(await jpeg(8, 8))));
  f.setStatus("dave", "revoked");
  await expectHidden(await get("dave", replyPhoto(topic.id, reply.id)));
  f.setStatus("dave", "active");
  // Retrying the same keys posts once; a changed retry conflicts.
  const staged = await stage(upload, "alice");
  const key = randomUUID();
  const first = await idOf(await postThread("alice", { title: "Retry", body: "x", photoId: staged.id }, key));
  const second = await idOf(await postThread("alice", { title: "Retry", body: "x", photoId: staged.id }, key));
  expect(second).toBe(first);
  // The same key with other text, another photo, or no photo conflicts; the same request returns the original and claims nothing new.
  const conflict = await postThread("alice", { title: "Retry", body: "changed", photoId: staged.id }, key);
  expect([conflict.status, await code(conflict)]).toEqual([409, "CREATE_OPERATION_CONFLICT"]);
  const spare = await stage(upload, "alice");
  for (const changed of [{ title: "Retry", body: "x", photoId: spare.id }, { title: "Retry", body: "x" }]) {
    const other = await postThread("alice", changed, key);
    expect([other.status, await code(other)]).toEqual([409, "CREATE_OPERATION_CONFLICT"]);
  }
  expect(fileOf(spare.id).row.messageId).toBeNull();
  // A reply behaves the same, including a photo-less original retried with a photo.
  const replyPhotoStage = await stage(upload, "alice");
  const replyKey = randomUUID();
  const firstReply = await idOf(await postReply("alice", first, { body: "r", photoId: replyPhotoStage.id }, replyKey));
  expect(await idOf(await postReply("alice", first, { body: "r", photoId: replyPhotoStage.id }, replyKey))).toBe(firstReply);
  for (const changed of [{ body: "r", photoId: spare.id }, { body: "r" }]) {
    const other = await postReply("alice", first, changed, replyKey);
    expect([other.status, await code(other)]).toEqual([409, "CREATE_OPERATION_CONFLICT"]);
  }
  const plainKey = randomUUID();
  await postReply("alice", first, { body: "plain" }, plainKey);
  const addedPhoto = await postReply("alice", first, { body: "plain", photoId: spare.id }, plainKey);
  expect([addedPhoto.status, await code(addedPhoto)]).toEqual([409, "CREATE_OPERATION_CONFLICT"]);
  expect(fileOf(spare.id).row.messageId).toBeNull();
  expect((await postThread("alice", { title: "Reuse", body: "x", photoId: staged.id })).status).toBe(404);
  expect((await postThread("alice", { title: "Nothing", body: "" })).status).toBe(400);
});

it("refuses an operation key already used for an upload in another place", async () => {
  const data = bytes(await jpeg(12, 12));
  const key = randomUUID();
  const id = await f.between("alice", "bob");
  expect((await uploadTo(threads + "/photos", "alice", data, key)).status).toBe(201);
  for (const url of [directUpload(id), chat("community") + "/photos"]) {
    const reused = await uploadTo(url, "alice", data, key);
    expect([reused.status, await code(reused)]).toEqual([409, "CREATE_OPERATION_CONFLICT"]);
  }
  const replay = await uploadTo(threads + "/photos", "alice", data, key);
  expect(replay.status).toBe(201);
});

it("never lets a photo staged for one place be attached in another", async () => {
  const id = await f.between("alice", "dave");
  const forDirect = await stage(directUpload(id), "alice");
  const forDiscussion = await stage(threads + "/photos", "alice");
  const forChat = await stage(chat("community") + "/photos", "alice");
  expect((await sendFeed("community", "alice", { body: "x", photoId: forDirect.id })).status).toBe(404);
  expect((await postThread("alice", { title: "x", body: "x", photoId: forDirect.id })).status).toBe(404);
  expect((await f.send("alice", id, "x", { photoId: forDiscussion.id })).status).toBe(404);
  expect((await f.send("alice", id, "x", { photoId: forChat.id })).status).toBe(404);
  expect((await postReply("alice", await idOf(await postThread("alice", { title: "t", body: "t" })), { body: "x", photoId: forChat.id })).status).toBe(404);
  // Each still works where it was staged.
  expect((await f.send("alice", id, "x", { photoId: forDirect.id }, randomUUID())).status).toBe(201);
  expect((await postThread("alice", { title: "x", body: "x", photoId: forDiscussion.id })).status).toBe(201);
  expect((await sendFeed("community", "alice", { body: "x", photoId: forChat.id })).status).toBe(201);
});

it("says a conversation's last message was a photo to its two participants, and that it is unavailable while photos are off", async () => {
  const id = await f.between("carol", "dave");
  const last = async (name: DirectName) => directConversationListSchema.parse(await (await get(name, f.base())).json()).items.find((item) => item.id === id)?.lastMessage;
  await f.message(await f.send("carol", id, "", { photoId: (await stage(directUpload(id), "carol")).id }));
  expect([await last("carol"), await last("dave")]).toEqual([{ kind: "photo", isOwn: true }, { kind: "photo", isOwn: false }]);
  await setSwitch("direct-message-photos", "off", "on");
  expect([await last("carol"), await last("dave")]).toEqual([{ kind: "photo-unavailable", isOwn: true }, { kind: "photo-unavailable", isOwn: false }]);
  await setSwitch("direct-message-photos", "on", "off");
  expect(await last("dave")).toEqual({ kind: "photo", isOwn: false });
  // A caption is the last line whether or not its photo shows.
  await f.message(await f.send("dave", id, "From the hall", { photoId: (await stage(directUpload(id), "dave")).id }));
  await setSwitch("direct-message-photos", "off", "on");
  expect(await last("carol")).toEqual({ kind: "text", isOwn: false, text: "From the hall" });
  await setSwitch("direct-message-photos", "on", "off");
});

it("lets only the owner switch photos in direct messages and in Discussions, hides photos already sent while off, and keeps report evidence", async () => {
  const id = await f.between("bob", "carol");
  const sent = await f.message(await f.send("bob", id, "", { photoId: (await stage(directUpload(id), "bob")).id }));
  const captioned = await f.message(await f.send("bob", id, "With words", { photoId: (await stage(directUpload(id), "bob")).id }));
  const topic = await idOf(await postThread("bob", { title: "Keep", body: "", photoId: (await stage(threads + "/photos", "bob")).id }));
  const reported = await f.app.request(f.base() + `/${id}/messages/${sent.id}/reports`, {
    cookie: f.cookies.carol, headers: { "idempotency-key": randomUUID() }, json: { expectedMessageVersion: 1, reason: "Not welcome" },
  });
  expect(reported.status).toBe(201);
  const report = `/api/communities/${f.communityId}/chat/reports/${chatReportReceiptSchema.parse(await reported.json()).id}`;
  const before = Buffer.from(await (await get("carol", directPhoto(id, sent.id))).arrayBuffer());
  for (const name of ["direct-message-photos", "discussion-photos"] as const) {
    expect((await f.app.request(featurePath(name), { cookie: f.cookies.alice, method: "PATCH", json: { mode: "off", expectedMode: "on" } })).status).toBe(404);
  }
  // The old settings are gone.
  for (const name of ["direct-message-photos", "discussion-photos", "chat-photos"]) expect((await get("owner", settings(name))).status).toBe(404);
  const stagedDirect = await stage(directUpload(id), "bob");
  const stagedDiscussion = await stage(threads + "/photos", "bob");
  await setSwitch("direct-message-photos", "off", "on");
  expect((await f.app.request(featurePath("direct-message-photos"), { cookie: f.cookies.owner, method: "PATCH", json: { mode: "on", expectedMode: "on" } })).status).toBe(409);
  await expectPhotosOff(await uploadTo(directUpload(id), "bob", bytes(await jpeg(8, 8))));
  await expectPhotosOff(await f.send("bob", id, "late", { photoId: stagedDirect.id }));
  expect((await f.send("bob", id, "text still works")).status).toBe(201);
  await expectHidden(await get("carol", directPhoto(id, sent.id)));
  const hiddenPage = directMessagePageSchema.parse(await (await get("bob", f.base() + `/${id}/messages`)).json());
  expect(hiddenPage.photosEnabled).toBe(false);
  expect(hiddenPage.items.find((item) => item.id === sent.id)).toMatchObject({ sequence: sent.sequence, body: null, photo: null, photoHidden: true });
  expect(hiddenPage.items.find((item) => item.id === captioned.id)).toMatchObject({ body: "With words", photo: null });
  // A report already made keeps its photo for the owner.
  expect(chatReportDetailSchema.parse(await (await get("owner", report)).json()).evidence).toMatchObject({ photo: { width: 40, height: 20 } });
  await expectImage(await get("owner", report + "/photo"));
  // Discussions and Chat are unaffected until their own switches change.
  expect((await uploadTo(threads + "/photos", "bob", bytes(await jpeg(8, 8)))).status).toBe(201);
  await setSwitch("discussion-photos", "off", "on");
  // Off now hides what was posted: the routes answer 404, and the topic comes back without its photo.
  await expectPhotosOff(await uploadTo(threads + "/photos", "bob", bytes(await jpeg(8, 8))));
  await expectPhotosOff(await postThread("bob", { title: "Late", body: "x", photoId: stagedDiscussion.id }));
  await expectPhotosOff(await postReply("bob", topic, { body: "late", photoId: stagedDiscussion.id }));
  const textReply = await postReply("bob", topic, { body: "text reply" });
  expect(textReply.status).toBe(201);
  await expectHidden(await get("carol", topicPhoto(topic)));
  expect(threadPageSchema.parse(await (await get("bob", threads)).json())).toMatchObject({ photosEnabled: false });
  expect(threadPageSchema.parse(await (await get("bob", threads)).json()).items.find(({ id: item }) => item === topic)?.photo).toBeNull();
  expect(threadDetailSchema.parse(await (await get("bob", `${threads}/${topic}`)).json())).toMatchObject({ photosEnabled: false, photo: null });
  await setSwitch("direct-message-photos", "on", "off");
  await setSwitch("discussion-photos", "on", "off");
  const shownPage = directMessagePageSchema.parse(await (await get("bob", f.base() + `/${id}/messages`)).json());
  expect(shownPage.photosEnabled).toBe(true);
  expect(shownPage.items.find((item) => item.id === sent.id)?.photo).toEqual(sent.photo);
  expect(Buffer.from(await (await get("carol", directPhoto(id, sent.id))).arrayBuffer()).equals(before)).toBe(true);
  expect((await f.send("bob", id, "Back", { photoId: stagedDirect.id })).status).toBe(201);
  expect(threadPageSchema.parse(await (await get("bob", threads)).json()).photosEnabled).toBe(true);
  await expectImage(await get("carol", topicPhoto(topic)));
  // Announcements have no switch: turning off Community Chat photos leaves the owner's Announcement photos alone.
  await setSwitch("chat-photos", "off", "on");
  try {
    expect((await uploadTo(chat("announcements") + "/photos", "owner", bytes(await jpeg(8, 8)))).status).toBe(201);
    await expectPhotosOff(await uploadTo(chat("community") + "/photos", "bob", bytes(await jpeg(8, 8))));
  } finally {
    await setSwitch("chat-photos", "on", "off");
  }
});

it("offers Add a photo in direct messages only to a participant who can send", async () => {
  const id = await f.between("carol", "alice");
  f.setStatus("alice", "active");
  expect((await f.app.request(f.base() + `/${id}/block`, { cookie: f.cookies.alice, method: "PUT" })).status).toBe(200);
  try {
    const page = directMessagePageSchema.parse(await (await get("carol", f.base() + `/${id}/messages`)).json());
    expect(page.photosEnabled).toBe(false);
    const refused = await uploadTo(directUpload(id), "carol", bytes(await jpeg(8, 8)));
    expect([refused.status, await code(refused)]).toEqual([409, "DIRECT_CONVERSATION_UNAVAILABLE"]);
  } finally {
    expect((await f.app.request(f.base() + `/${id}/block`, { cookie: f.cookies.alice, method: "DELETE" })).status).toBe(200);
  }
  expect(directMessagePageSchema.parse(await (await get("carol", f.base() + `/${id}/messages`)).json()).photosEnabled).toBe(true);
});

it("shares the hourly upload limit across every place", async () => {
  const photographer = f.member("dave");
  const now = Date.now();
  const places: Place[] = ["community", "announcements", "direct", "discussion"];
  const recent = f.app.db.select().from(chatPhoto).where(eq(chatPhoto.uploaderId, photographer.id)).all()
    .filter((photo) => photo.createdAt.getTime() > now - 3_600_000).length;
  for (let index = recent; index < chatPhotoHourlyLimit - 1; index += 1) {
    f.app.db.insert(chatPhoto).values({
      id: randomUUID(), communityId: f.communityId, uploaderId: photographer.id, operationKey: randomUUID(), fingerprint: "x", storageKey: randomUUID(),
      width: 1, height: 1, place: places[index % places.length] ?? "community", createdAt: new Date(now - 60_000), discardedAt: new Date(now), fileRemovedAt: new Date(now),
    }).run();
  }
  const id = await f.between("dave", "alice");
  expect((await uploadTo(threads + "/photos", "dave", bytes(await jpeg(8, 8)))).status).toBe(201);
  const limited = await uploadTo(directUpload(id), "dave", bytes(await jpeg(8, 8)));
  expect([limited.status, await code(limited)]).toEqual([429, "CHAT_PHOTO_RATE_LIMITED"]);
  expect((await uploadTo(chat("community") + "/photos", "dave", bytes(await jpeg(8, 8)))).status).toBe(429);
});

it("keeps a reported direct-message photo for reviewers only, until the evidence expires", async () => {
  const id = await f.between("alice", "bob");
  const staged = await stage(directUpload(id), "bob");
  const sent = await f.message(await f.send("bob", id, "Reported photo", { photoId: staged.id }));
  const submitted = await f.app.request(f.base() + `/${id}/messages/${sent.id}/reports`, {
    cookie: f.cookies.alice, headers: { "idempotency-key": randomUUID() }, json: { expectedMessageVersion: 1, reason: "Not welcome" },
  });
  expect(submitted.status).toBe(201);
  const receipt = chatReportReceiptSchema.parse(await submitted.json());
  expect(f.app.db.select().from(directMessageReport).where(eq(directMessageReport.id, receipt.id)).get()?.evidencePhotoId).toBe(staged.id);
  // The author removes the message, but the report keeps the file.
  const removed = await f.app.request(f.base() + `/${id}/messages/${sent.id}`, {
    cookie: f.cookies.bob, method: "DELETE", json: { expectedVersion: 1, operationKey: randomUUID() },
  });
  expect(removed.status).toBe(200);
  const { row, file } = fileOf(staged.id);
  expect(existsSync(file)).toBe(true);
  const reports = `/api/communities/${f.communityId}/chat/reports/${receipt.id}`;
  const detail = chatReportDetailSchema.parse(await (await get("owner", reports)).json());
  expect(detail.evidence).toMatchObject({ text: "Reported photo", photo: { width: 40, height: 20 } });
  await expectImage(await get("owner", reports + "/photo"));
  for (const name of ["alice", "bob", "carol", "other"] as const) expect((await get(name, reports + "/photo")).status).toBe(404);
  // Once the evidence expires, the photo is unreachable and its file goes at the next sweep.
  f.app.db.update(directMessageReport).set({ expiresAt: new Date(Date.now() - 1_000) }).where(eq(directMessageReport.id, receipt.id)).run();
  f.app.db.update(chatPhoto).set({ retainUntil: new Date(Date.now() - 1_000) }).where(eq(chatPhoto.id, row.id)).run();
  expect((await get("owner", reports + "/photo")).status).toBe(404);
  await f.app.restart();
  expect(existsSync(file)).toBe(false);
  expect(f.app.db.select().from(directMessageReport).where(eq(directMessageReport.id, receipt.id)).get()?.evidencePhotoId).toBeNull();
});

it("shows a direct-message report about the owner's photo to platform staff only", async () => {
  const id = await f.between("alice", "owner");
  const staged = await stage(directUpload(id), "owner");
  const sent = await f.message(await f.send("owner", id, "", { photoId: staged.id }));
  const submitted = await f.app.request(f.base() + `/${id}/messages/${sent.id}/reports`, {
    cookie: f.cookies.alice, headers: { "idempotency-key": randomUUID() }, json: { expectedMessageVersion: 1 },
  });
  expect(submitted.status).toBe(201);
  const receipt = chatReportReceiptSchema.parse(await submitted.json());
  expect((await get("owner", `/api/communities/${f.communityId}/chat/reports/${receipt.id}/photo`)).status).toBe(404);
  const staffDetail = await get("staff", `/api/staff/chat-reports/${receipt.id}`);
  expect(staffDetail.status).toBe(200);
  expect(z.looseObject({ evidence: z.looseObject({ photo: z.looseObject({ width: z.number() }) }) }).parse(await staffDetail.json()).evidence.photo.width).toBe(40);
  await expectImage(await get("staff", `/api/staff/chat-reports/${receipt.id}/photo`));
  expect((await get("alice", `/api/staff/chat-reports/${receipt.id}/photo`)).status).toBeGreaterThanOrEqual(403);
  expect(f.app.db.select().from(chatMessageReport).where(eq(chatMessageReport.id, receipt.id)).get()).toBeUndefined();
});
