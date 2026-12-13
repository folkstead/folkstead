import { afterAll, beforeAll, expect, it } from "vitest";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { blockedMemberIds } from "./blocked-members.js";
import { DirectMessagesModule } from "./direct-messages.module.js";
import { directBlock, directConversation } from "./schema.js";

let app: FeatureTestApp;
let communityId: string;
let otherCommunityId: string;
const members = new Map<string, string>();

const member = (name: string) => {
  const id = members.get(name);
  if (!id) throw new Error("Missing member " + name);
  return id;
};

function converse(community: string, first: string, second: string, blockers: string[]) {
  const [low, high] = first < second ? [first, second] : [second, first];
  const id = crypto.randomUUID();
  app.db.insert(directConversation).values({
    id, communityId: community, lowMemberId: low, highMemberId: high, createdById: low, createOperationKey: id, createFingerprint: id,
    createdAt: new Date(), lastActivityAt: new Date(),
  }).run();
  for (const blockerId of blockers) app.db.insert(directBlock).values({ communityId: community, conversationId: id, blockerId, createdAt: new Date() }).run();
}

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => [DirectMessagesModule.register(db, auth)]);
  const ownerAccount = app.register("bm-owner@example.test");
  communityId = app.createCommunity(ownerAccount, "Blocks");
  otherCommunityId = app.createCommunity(ownerAccount, "Elsewhere");
  for (const name of ["a", "b", "c", "d", "e"]) {
    members.set(name, app.join(communityId, app.register("bm-" + name + "@example.test"), name.toUpperCase()));
  }
});
afterAll(async () => app?.close());

it("lists the other member of every conversation with a block from either side", () => {
  converse(communityId, member("a"), member("b"), [member("a")]);
  converse(communityId, member("c"), member("a"), [member("a"), member("c")]);
  converse(communityId, member("d"), member("a"), [member("d")]);
  converse(communityId, member("e"), member("a"), []);
  expect(blockedMemberIds(app.db, communityId, member("a"))).toEqual(new Set([member("b"), member("c"), member("d")]));
  expect(blockedMemberIds(app.db, communityId, member("b"))).toEqual(new Set([member("a")]));
  expect(blockedMemberIds(app.db, communityId, member("e"))).toEqual(new Set());
});

it("ignores blocks in other communities", () => {
  expect(blockedMemberIds(app.db, otherCommunityId, member("a"))).toEqual(new Set());
});
