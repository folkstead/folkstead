import { createHash, randomBytes, randomUUID } from "node:crypto";
import { BadGatewayException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, desc, eq, gt, isNull, ne } from "drizzle-orm";
import type { AcceptInvitation, Invitation } from "../../../../libs/contracts/src/invitation.js";
import { recordMemberJoined } from "../chat/chat-notices.js";
import { ChatFeedWakeups } from "../chat/feed-changes.js";
import { CommunitiesService } from "../communities/communities.service.js";
import { assertDisplayNameAvailable } from "../communities/display-names.js";
import { MembershipGuard } from "../communities/membership.guard.js";
import { APP_CONFIG } from "../config.js";
import type { AppConfig } from "../config.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { chatFeedHead, chatReadPosition, community, invitation, membership, user } from "../db/schema.js";
import { MAIL } from "../mail/mail.service.js";
import type { MailService } from "../mail/mail.service.js";

const invitationLifetime = 7 * 24 * 60 * 60 * 1_000;

function hash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function missing() {
  return new NotFoundException({ code: "INVITATION_NOT_FOUND" });
}

function project(row: typeof invitation.$inferSelect): Invitation {
  let status: Invitation["status"] = "pending";
  if (row.acceptedAt) status = "accepted";
  else if (row.revokedAt) status = "revoked";
  else if (row.expiresAt <= new Date()) status = "expired";
  return { id: row.id, email: row.email, status, deliveryStatus: row.deliveryStatus, expiresAt: row.expiresAt.toISOString() };
}

function freshInvitation(communityId: string, email: string, now: Date) {
  const token = randomBytes(32).toString("base64url");
  return {
    token,
    values: {
      id: randomUUID(),
      communityId,
      email,
      tokenHash: hash(token),
      createdAt: now,
      expiresAt: new Date(now.getTime() + invitationLifetime),
    },
  };
}

function validInvitation(db: Pick<AppDatabase, "select">, token: string, email: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw missing();
  const found = db.select({
    id: invitation.id,
    communityId: invitation.communityId,
    slug: community.slug,
    name: community.name,
    purpose: community.purpose,
    guidelines: community.guidelines,
    chatHistory: community.chatHistory,
    joinNotices: community.joinNotices,
  }).from(invitation).innerJoin(community, eq(invitation.communityId, community.id))
    .where(and(
      eq(invitation.tokenHash, hash(token)),
      eq(invitation.email, email.toLowerCase()),
      isNull(invitation.acceptedAt),
      isNull(invitation.revokedAt),
      gt(invitation.expiresAt, new Date()),
    )).get();
  if (!found) throw missing();
  return found;
}

function checkRecipient(db: Pick<AppDatabase, "select">, communityId: string, email: string, now: Date, replacing?: string) {
  const alreadyMember = db.select({ id: membership.id }).from(membership).innerJoin(user, eq(user.id, membership.accountId))
    .where(and(eq(membership.communityId, communityId), eq(user.email, email))).get();
  if (alreadyMember) throw new ConflictException({ code: "ALREADY_MEMBER" });
  const pending = db.select({ id: invitation.id }).from(invitation).where(and(
    eq(invitation.communityId, communityId),
    eq(invitation.email, email),
    isNull(invitation.acceptedAt),
    isNull(invitation.revokedAt),
    gt(invitation.expiresAt, now),
    replacing === undefined ? undefined : ne(invitation.id, replacing),
  )).get();
  if (pending) throw new ConflictException({ code: "INVITATION_ALREADY_PENDING" });
}

function createInvitation(db: AppDatabase, communityId: string, email: string, deliveryStatus: "pending" | "not_requested") {
  const now = new Date();
  const generated = freshInvitation(communityId, email, now);
  const created = db.transaction((tx) => {
    checkRecipient(tx, communityId, email, now);
    return tx.insert(invitation).values({ ...generated.values, deliveryStatus }).returning().get();
  }, { behavior: "immediate" });
  return { created, token: generated.token };
}

@Injectable()
export class InvitationsService {
  constructor(
    @Inject(DATABASE) private readonly db: AppDatabase,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(MAIL) private readonly mail: MailService,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
    @Inject(CommunitiesService) private readonly communities: CommunitiesService,
    @Inject(ChatFeedWakeups) private readonly chatWakeups: ChatFeedWakeups,
  ) {}

  list(accountId: string, communityId: string): Invitation[] {
    this.memberships.require(accountId, communityId, "owner");
    return this.db.select().from(invitation).where(eq(invitation.communityId, communityId))
      .orderBy(desc(invitation.createdAt), desc(invitation.id)).all().map(project);
  }

  issue(accountId: string, communityId: string, email: string): Promise<Invitation> {
    this.memberships.require(accountId, communityId, "owner");
    const { created, token } = createInvitation(this.db, communityId, email, "pending");
    return this.deliver(created, token);
  }

  generate(accountId: string, communityId: string, email: string) {
    this.memberships.require(accountId, communityId, "owner");
    const { created, token } = createInvitation(this.db, communityId, email, "not_requested");
    return { invitation: project(created), url: new URL("/invitations/" + token, this.config.origin).href };
  }

  revoke(accountId: string, communityId: string, id: string) {
    this.memberships.require(accountId, communityId, "owner");
    this.db.transaction((tx) => {
      const where = and(eq(invitation.communityId, communityId), eq(invitation.id, id));
      const current = tx.select().from(invitation).where(where).get();
      if (!current) throw missing();
      if (current.acceptedAt) throw new ConflictException({ code: "INVITATION_ALREADY_ACCEPTED" });
      if (!current.revokedAt) tx.update(invitation).set({ revokedAt: new Date() }).where(where).run();
    }, { behavior: "immediate" });
  }

  retry(accountId: string, communityId: string, id: string): Promise<Invitation> {
    this.memberships.require(accountId, communityId, "owner");
    const { created, token } = this.db.transaction((tx) => {
      const where = and(eq(invitation.communityId, communityId), eq(invitation.id, id));
      const current = tx.select().from(invitation).where(where).get();
      if (!current) throw missing();
      if (current.acceptedAt) throw new ConflictException({ code: "INVITATION_ALREADY_ACCEPTED" });
      if (current.revokedAt) throw new ConflictException({ code: "INVITATION_ALREADY_REVOKED" });
      if (current.deliveryStatus === "not_requested") throw new ConflictException({ code: "INVITATION_EMAIL_NOT_REQUESTED" });
      const now = new Date();
      checkRecipient(tx, communityId, current.email, now, current.id);
      const { token, values } = freshInvitation(communityId, current.email, now);
      tx.update(invitation).set({ revokedAt: now }).where(where).run();
      return { created: tx.insert(invitation).values(values).returning().get(), token };
    }, { behavior: "immediate" });
    return this.deliver(created, token);
  }

  preview(email: string, token: string) {
    const { name, purpose, guidelines, chatHistory } = validInvitation(this.db, token, email);
    return { name, purpose, guidelines, chatHistory };
  }

  accept(accountId: string, email: string, token: string, { displayName, guidelines }: AcceptInvitation) {
    const { slug, communityId } = this.db.transaction((tx) => {
      const link = validInvitation(tx, token, email);
      const existing = tx.select({ id: membership.id }).from(membership).where(and(
        eq(membership.communityId, link.communityId), eq(membership.accountId, accountId),
      )).get();
      if (existing) throw new ConflictException({ code: "ALREADY_MEMBER" });
      if (link.guidelines !== guidelines) throw new ConflictException({ code: "INVITATION_GUIDELINES_CHANGED" });
      assertDisplayNameAvailable(tx, link.communityId, displayName);
      const now = new Date();
      const membershipId = randomUUID();
      tx.insert(membership).values({
        id: membershipId,
        communityId: link.communityId,
        accountId,
        displayName,
        role: "member",
        createdAt: now,
      }).run();
      for (const feed of ["community", "announcements"] as const) {
        const sequence = tx.select({ sequence: chatFeedHead.messageHead }).from(chatFeedHead).where(and(
          eq(chatFeedHead.communityId, link.communityId), eq(chatFeedHead.feed, feed),
        )).get()?.sequence ?? 0;
        // The rule in force now is recorded for good: a floor at the current tail hides everything sent earlier.
        tx.insert(chatReadPosition).values({
          communityId: link.communityId, feed, memberId: membershipId, sequence,
          historyFloor: link.chatHistory === "after-join" ? sequence : null, updatedAt: now,
        }).run();
      }
      // After the read position and history floor, so the newcomer sees their own join notice. The owner's switch is read in this
      // same transaction, so a notice is never posted after it is turned off.
      if (link.joinNotices === "on") recordMemberJoined(tx, link.communityId, membershipId, now);
      tx.update(invitation).set({ acceptedAt: now }).where(eq(invitation.id, link.id)).run();
      return { slug: link.slug, communityId: link.communityId };
    }, { behavior: "immediate" });
    this.chatWakeups.notify(communityId, "community");
    return this.communities.summary(accountId, slug);
  }

  private async deliver(row: typeof invitation.$inferSelect, token: string): Promise<Invitation> {
    const where = eq(invitation.id, row.id);
    try {
      await this.mail.send({
        to: row.email,
        subject: "Your Folkstead invitation",
        text: new URL("/invitations/" + token, this.config.origin).href,
      });
    } catch {
      this.db.update(invitation).set({ deliveryStatus: "failed" }).where(where).run();
      throw new BadGatewayException({ code: "INVITATION_DELIVERY_FAILED" });
    }
    const current = this.db.update(invitation).set({ deliveryStatus: "sent" }).where(where).returning().get();
    return project(current);
  }
}
