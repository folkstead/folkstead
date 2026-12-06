import { createHash, randomBytes, randomUUID } from "node:crypto";
import { BadGatewayException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import type { Invitation } from "../../../../libs/contracts/src/invitation.js";
import { CommunitiesService } from "../communities/communities.service.js";
import { MembershipGuard } from "../communities/membership.guard.js";
import { APP_CONFIG } from "../config.js";
import type { AppConfig } from "../config.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { community, invitation, membership, user } from "../db/schema.js";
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

@Injectable()
export class InvitationsService {
  constructor(
    @Inject(DATABASE) private readonly db: AppDatabase,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(MAIL) private readonly mail: MailService,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
    @Inject(CommunitiesService) private readonly communities: CommunitiesService,
  ) {}

  list(accountId: string, communityId: string): Invitation[] {
    this.memberships.require(accountId, communityId, "owner");
    return this.db.select().from(invitation).where(eq(invitation.communityId, communityId))
      .orderBy(desc(invitation.createdAt), desc(invitation.id)).all().map(project);
  }

  issue(accountId: string, communityId: string, email: string): Promise<Invitation> {
    this.memberships.require(accountId, communityId, "owner");
    const now = new Date();
    const { token, values } = freshInvitation(communityId, email, now);
    const created = this.db.transaction((tx) => {
      const alreadyMember = tx.select({ id: membership.id }).from(membership).innerJoin(user, eq(user.id, membership.accountId))
        .where(and(eq(membership.communityId, communityId), eq(user.email, email))).get();
      if (alreadyMember) throw new ConflictException({ code: "ALREADY_MEMBER" });
      const pending = tx.select({ id: invitation.id }).from(invitation).where(and(
        eq(invitation.communityId, communityId),
        eq(invitation.email, email),
        isNull(invitation.acceptedAt),
        isNull(invitation.revokedAt),
        gt(invitation.expiresAt, now),
      )).get();
      if (pending) throw new ConflictException({ code: "INVITATION_ALREADY_PENDING" });
      return tx.insert(invitation).values(values).returning().get();
    }, { behavior: "immediate" });
    return this.deliver(created, token);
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
      const now = new Date();
      const anotherPending = tx.select({ id: invitation.id }).from(invitation).where(and(
        eq(invitation.communityId, communityId),
        eq(invitation.email, current.email),
        isNull(invitation.acceptedAt),
        isNull(invitation.revokedAt),
        gt(invitation.expiresAt, now),
      )).get();
      if (anotherPending && anotherPending.id !== current.id) {
        throw new ConflictException({ code: "INVITATION_ALREADY_PENDING" });
      }
      const { token, values } = freshInvitation(communityId, current.email, now);
      tx.update(invitation).set({ revokedAt: now }).where(where).run();
      return { created: tx.insert(invitation).values(values).returning().get(), token };
    }, { behavior: "immediate" });
    return this.deliver(created, token);
  }

  preview(email: string, token: string) {
    const { name, purpose, guidelines } = validInvitation(this.db, token, email);
    return { name, purpose, guidelines };
  }

  accept(accountId: string, email: string, token: string, displayName: string) {
    const slug = this.db.transaction((tx) => {
      const link = validInvitation(tx, token, email);
      const existing = tx.select({ id: membership.id }).from(membership).where(and(
        eq(membership.communityId, link.communityId), eq(membership.accountId, accountId),
      )).get();
      if (existing) throw new ConflictException({ code: "ALREADY_MEMBER" });
      const now = new Date();
      tx.insert(membership).values({
        id: randomUUID(),
        communityId: link.communityId,
        accountId,
        displayName,
        role: "member",
        createdAt: now,
      }).run();
      tx.update(invitation).set({ acceptedAt: now }).where(eq(invitation.id, link.id)).run();
      return link.slug;
    }, { behavior: "immediate" });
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
