import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { expect } from "vitest";
import { z } from "zod";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { directConversationSchema, directMessageSchema } from "#direct-messages/contracts";
import type { DirectConversation, DirectMessage } from "#direct-messages/contracts";
import { membership, user } from "#platform/api/schema";
import { openTestApp } from "./test-app.js";
import type { PushProvider } from "../notifications/push-provider.js";

export const directNames = ["owner", "alice", "bob", "carol", "dave", "staff", "other"] as const;
export type DirectName = typeof directNames[number];

// One community with an owner and four members, and a second community where Alice and Bob also belong under
// other profiles. "staff" is a platform staff account with no membership; "other" owns the second community.
export async function openDirectFixture(prefix: string, options: { staff?: boolean; push?: PushProvider } = {}) {
  const email = (name: DirectName) => `${prefix}-${name}@example.test`;
  const app = await openTestApp({ staffEmails: options.staff === false ? [] : [email("staff")], ...(options.push ? { push: options.push } : {}) });
  for (const name of directNames) await app.register(email(name));
  const cookies: Record<DirectName, string> = { owner: "", alice: "", bob: "", carol: "", dave: "", staff: "", other: "" };
  for (const name of directNames) cookies[name] = await app.signIn(email(name));

  async function createCommunity(name: string, cookie: string) {
    const response = await app.request("/api/communities", {
      cookie, headers: { "idempotency-key": randomUUID() },
      json: { name, purpose: "Talk together", guidelines: "Be kind.", theme: "grove", displayName: "Owner" },
    });
    expect(response.status).toBe(201);
    return communitySchema.parse(await response.json()).id;
  }

  async function join(id: string, name: DirectName, displayName: string, inviter: string) {
    const address = email(name);
    expect((await app.request(`/api/communities/${id}/invitations`, { cookie: inviter, json: { email: address } })).status).toBe(201);
    const mail = app.inbox.messages.findLast((item) => item.to === address);
    const token = mail ? new URL(/^https?:\/\/\S+$/m.exec(mail.text)?.[0] ?? "").pathname.split("/").at(-1) : undefined;
    if (!token) throw new Error("Missing invitation token");
    const accepted = await app.request(`/api/invitations/${token}/accept`, {
      cookie: cookies[name], json: { displayName, guidelinesAccepted: true, guidelines: "Be kind." },
    });
    expect(accepted.status).toBe(201);
  }

  const communityId = await createCommunity("Direct community", cookies.owner);
  const otherCommunityId = await createCommunity("Other direct community", cookies.other);
  const displayNames = { alice: "Alice", bob: "Bob", carol: "Carol", dave: "Dave" };
  for (const name of ["alice", "bob", "carol", "dave"] as const) await join(communityId, name, displayNames[name], cookies.owner);
  await join(otherCommunityId, "alice", "Alice elsewhere", cookies.other);
  await join(otherCommunityId, "bob", "Bob elsewhere", cookies.other);

  function member(name: DirectName, id = communityId) {
    const account = app.db.select().from(user).where(eq(user.email, email(name))).get();
    const row = account ? app.db.select().from(membership).where(and(eq(membership.communityId, id), eq(membership.accountId, account.id))).get() : undefined;
    if (!row?.accountId) throw new Error("Missing membership for " + name);
    return { ...row, accountId: row.accountId };
  }

  const base = (id = communityId) => `/api/communities/${id}/direct-messages`;

  function open(name: DirectName, memberId: string, id = communityId, key: string = randomUUID()) {
    return app.request(base(id), { cookie: cookies[name], headers: { "idempotency-key": key }, json: { memberId } });
  }

  async function conversation(response: Response, status = 200): Promise<DirectConversation> {
    expect(response.status).toBe(status);
    return directConversationSchema.parse(await response.json());
  }

  // Opens (or creates) the conversation between two members of the community and returns its ID.
  async function between(from: DirectName, to: DirectName, id = communityId) {
    return (await conversation(await open(from, member(to, id).id, id))).id;
  }

  function send(name: DirectName, conversationId: string, body: string, extra: object = {}, key: string = randomUUID(), id = communityId) {
    return app.request(base(id) + `/${conversationId}/messages`, { cookie: cookies[name], headers: { "idempotency-key": key }, json: { body, ...extra } });
  }

  async function message(response: Response, status = 201): Promise<DirectMessage> {
    expect(response.status).toBe(status);
    return directMessageSchema.parse(await response.json());
  }

  async function code(response: Response) {
    return z.looseObject({ code: z.string().optional() }).parse(await response.json()).code;
  }

  async function header(name: DirectName, conversationId: string, id = communityId) {
    return conversation(await app.request(base(id) + `/${conversationId}`, { cookie: cookies[name] }));
  }

  const setStatus = (name: DirectName, status: "active" | "suspended" | "revoked", id = communityId) => {
    app.db.update(membership).set({ status }).where(eq(membership.id, member(name, id).id)).run();
  };

  return {
    app, cookies, communityId, otherCommunityId, email, member, base, open, conversation, between, send, message, code, header, setStatus,
    close: () => app.close(),
  };
}

export type DirectFixture = Awaited<ReturnType<typeof openDirectFixture>>;
