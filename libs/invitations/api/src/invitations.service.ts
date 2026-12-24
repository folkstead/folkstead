import { createHash, randomBytes, randomUUID } from "node:crypto";
import { BadGatewayException, BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, desc, eq, gt, isNull, ne } from "drizzle-orm";
import type { AdminPermission } from "#contracts/community";
import { generateUnboundInvitationSchema } from "#invitations/contracts";
import type { AcceptInvitation, AddMemberDirectly, BoundInvitation, DirectMemberLink, GenerateUnboundInvitation, Invitation, InvitationPreview, UnboundInvitation } from "#invitations/contracts";
import { accountEligibleToJoin, assertDisplayNameAvailable, CommunitiesService, displayNameInUse } from "#communities/api";
import type { AutomaticPosts, Database, MailService } from "#platform/api";
import { invitation } from "./schema.js";
import { APP_CONFIG, AUTOMATIC_POSTS, CommunityWakeups, featureEnabled, hasPasskey, isPlaceholderEmail, MAIL, MemberLifecycle, MembershipGuard, DATABASE, recordCommunityActivity, recordSwitchingPrompt, validation } from "#platform/api";
import { community, membership, user } from "#platform/api/schema";

const invitationLifetime = 7 * 24 * 60 * 60 * 1_000;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

function hash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function missing() {
  return new NotFoundException({ code: "INVITATION_NOT_FOUND" });
}

function invitationDetails(row: typeof invitation.$inferSelect) {
  let status: Invitation["status"] = "pending";
  if (row.acceptedAt) status = "accepted";
  else if (row.revokedAt) status = "revoked";
  else if (row.expiresAt <= new Date()) status = "expired";
  return { id: row.id, status, expiresAt: row.expiresAt.toISOString() };
}

function projectBound(row: typeof invitation.$inferSelect, email: string): BoundInvitation {
  return { ...invitationDetails(row), email, deliveryStatus: row.deliveryStatus };
}

function projectUnbound(row: typeof invitation.$inferSelect): UnboundInvitation {
  return { ...invitationDetails(row), email: null, recipientLabel: row.recipientLabel, deliveryStatus: "not_requested" };
}

function freshInvitation(communityId: string, now: Date) {
  const token = randomBytes(32).toString("base64url");
  return {
    token,
    values: {
      id: randomUUID(),
      communityId,
      tokenHash: hash(token),
      createdAt: now,
      expiresAt: new Date(now.getTime() + invitationLifetime),
    },
  };
}

export function invitationByToken(db: Pick<Database, "select">, token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw missing();
  const found = db.select({
    id: invitation.id,
    communityId: invitation.communityId,
    email: invitation.email,
    proposedDisplayName: invitation.proposedDisplayName,
    acceptedAt: invitation.acceptedAt,
    revokedAt: invitation.revokedAt,
    expiresAt: invitation.expiresAt,
    slug: community.slug,
    name: community.name,
    purpose: community.purpose,
    guidelines: community.guidelines,
    chatHistory: community.chatHistory,
    features: { featureSwitches: community.featureSwitches, plan: community.plan, featureAvailability: community.featureAvailability },
  }).from(invitation).innerJoin(community, eq(invitation.communityId, community.id))
    .where(eq(invitation.tokenHash, hash(token))).get();
  if (!found) throw missing();
  return found;
}

type InvitationLink = ReturnType<typeof invitationByToken>;

function pendingInvitation(id: string, now: Date) {
  return and(eq(invitation.id, id), isNull(invitation.acceptedAt), isNull(invitation.revokedAt), gt(invitation.expiresAt, now));
}

export function requirePendingInvitation(link: InvitationLink, now: Date) {
  if (link.acceptedAt || link.revokedAt || link.expiresAt <= now) throw missing();
}

export function requireInvitationRecipient(link: InvitationLink, verifiedEmail: string | null) {
  if (link.email === null) return;
  if (verifiedEmail === null || isPlaceholderEmail(verifiedEmail) || link.email !== verifiedEmail.toLowerCase()) throw missing();
}

export function requireEmailFreeInvitation(db: Pick<Database, "select">, link: InvitationLink, now: Date) {
  requirePendingInvitation(link, now);
  if (link.email !== null || db.select({ policy: community.emailPolicy }).from(community)
    .where(eq(community.id, link.communityId)).get()?.policy !== "no-email-required") throw missing();
}

function projectPreview(link: InvitationLink): InvitationPreview {
  const { name, purpose, guidelines, chatHistory, features, proposedDisplayName } = link;
  return {
    name, purpose, guidelines,
    ...(featureEnabled(features, "chat") ? { chatHistory } : {}),
    ...(proposedDisplayName === null ? {} : { proposedDisplayName }),
  };
}

function requireEligibleRecipient(db: Pick<Database, "select">, link: InvitationLink, accountId: string, now: Date) {
  // A direct link works only while the community admits people without an email, whoever opens it.
  if (link.proposedDisplayName === null) requirePendingInvitation(link, now);
  else requireEmailFreeInvitation(db, link, now);
  const account = accountEligibleToJoin(db, link.communityId, accountId);
  if (!account) throw missing();
  requireInvitationRecipient(link, account.email);
  return account;
}

function checkRecipient(db: Pick<Database, "select">, communityId: string, email: string, now: Date, replacing?: string) {
  if (isPlaceholderEmail(email)) {
    throw new BadRequestException({ code: "INVALID_INPUT", fieldErrors: { email: ["Enter a valid email address."] } });
  }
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

function createInvitation(db: Database, accountId: string, communityId: string, email: string, deliveryStatus: "pending" | "not_requested") {
  const now = new Date();
  const generated = freshInvitation(communityId, now);
  const created = db.transaction((tx) => {
    const inviter = tx.select({ email: user.email }).from(user).where(eq(user.id, accountId)).get();
    if (inviter?.email.trim().toLowerCase() === email) {
      throw new BadRequestException({ code: "INVITATION_SELF_EMAIL", fieldErrors: { email: ["That’s your email. Enter theirs."] } });
    }
    checkRecipient(tx, communityId, email, now);
    return tx.insert(invitation).values({ ...generated.values, email, deliveryStatus }).returning().get();
  }, { behavior: "immediate" });
  return { created, token: generated.token };
}

interface InvitationsConfig {
  origin: string;
}

@Injectable()
export class InvitationsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(APP_CONFIG) private readonly config: InvitationsConfig,
    @Inject(MAIL) private readonly mail: MailService,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
    @Inject(CommunitiesService) private readonly communities: CommunitiesService,
    @Inject(MemberLifecycle) private readonly lifecycle: MemberLifecycle,
    @Inject(AUTOMATIC_POSTS) private readonly posts: AutomaticPosts,
    @Inject(CommunityWakeups) private readonly wakeups: CommunityWakeups,
  ) {}

  list(accountId: string, communityId: string): Invitation[] {
    this.memberships.require(accountId, communityId, "admin");
    return this.db.select().from(invitation).where(eq(invitation.communityId, communityId))
      .orderBy(desc(invitation.createdAt), desc(invitation.id)).all()
      .map((row) => row.email === null ? projectUnbound(row) : projectBound(row, row.email));
  }

  issue(accountId: string, communityId: string, email: string): Promise<BoundInvitation> {
    this.memberships.require(accountId, communityId, "admin");
    const { created, token } = createInvitation(this.db, accountId, communityId, email, "pending");
    return this.deliver(created, email, token);
  }

  generate(accountId: string, communityId: string, email: string) {
    this.memberships.require(accountId, communityId, "admin");
    const { created, token } = createInvitation(this.db, accountId, communityId, email, "not_requested");
    return { invitation: projectBound(created, email), url: this.linkUrl(token) };
  }

  /** Revoke a lost link before creating one with a new operation ID. */
  generateUnbound(accountId: string, communityId: string, input: GenerateUnboundInvitation): { invitation: UnboundInvitation; url?: string } {
    const { operationId, recipientLabel = null } = validation(generateUnboundInvitationSchema, input);
    return this.db.transaction((tx) => this.createUnbound(tx, accountId, communityId, "admin", {
      operationId, recipientLabel, proposedDisplayName: null,
    }), { behavior: "immediate" });
  }

  /** The person chooses their own username and password from the link. The admin only suggests a name. */
  addMemberDirectly(accountId: string, communityId: string, { operationId, displayName }: AddMemberDirectly): DirectMemberLink {
    return this.db.transaction((tx) => ({
      ...this.createUnbound(tx, accountId, communityId, "addMembers", {
        operationId, recipientLabel: displayName, proposedDisplayName: displayName,
      }),
      nameTaken: displayNameInUse(tx, communityId, displayName),
    }), { behavior: "immediate" });
  }

  private createUnbound(
    tx: Transaction, accountId: string, communityId: string, level: "admin" | AdminPermission,
    { operationId, recipientLabel, proposedDisplayName }: { operationId: string; recipientLabel: string | null; proposedDisplayName: string | null },
  ): { invitation: UnboundInvitation; url?: string } {
    const access = this.memberships.require(accountId, communityId, level);
    const previous = tx.select().from(invitation).where(and(
      eq(invitation.communityId, communityId), eq(invitation.operationId, operationId),
    )).get();
    if (previous) {
      if (previous.recipientLabel !== recipientLabel || previous.proposedDisplayName !== proposedDisplayName) {
        throw new ConflictException({ code: "CREATE_OPERATION_CONFLICT" });
      }
      return { invitation: projectUnbound(previous) };
    }
    if (access.community.emailPolicy !== "no-email-required") {
      throw new ConflictException({ code: "UNBOUND_INVITATIONS_DISABLED" });
    }
    const { token, values } = freshInvitation(communityId, new Date());
    const created = tx.insert(invitation).values({
      ...values, operationId, recipientLabel, proposedDisplayName, deliveryStatus: "not_requested",
    }).returning().get();
    return { invitation: projectUnbound(created), url: this.linkUrl(token) };
  }

  revoke(accountId: string, communityId: string, id: string) {
    this.memberships.require(accountId, communityId, "admin");
    this.db.transaction((tx) => {
      const where = and(eq(invitation.communityId, communityId), eq(invitation.id, id));
      const current = tx.select().from(invitation).where(where).get();
      if (!current) throw missing();
      if (current.acceptedAt) throw new ConflictException({ code: "INVITATION_ALREADY_ACCEPTED" });
      if (!current.revokedAt) tx.update(invitation).set({ revokedAt: new Date() }).where(where).run();
    }, { behavior: "immediate" });
  }

  retry(accountId: string, communityId: string, id: string): Promise<BoundInvitation> {
    this.memberships.require(accountId, communityId, "admin");
    const { created, email, token } = this.db.transaction((tx) => {
      const where = and(eq(invitation.communityId, communityId), eq(invitation.id, id));
      const current = tx.select().from(invitation).where(where).get();
      if (!current) throw missing();
      if (current.acceptedAt) throw new ConflictException({ code: "INVITATION_ALREADY_ACCEPTED" });
      if (current.revokedAt) throw new ConflictException({ code: "INVITATION_ALREADY_REVOKED" });
      const { email } = current;
      if (email === null || current.deliveryStatus === "not_requested") throw new ConflictException({ code: "INVITATION_EMAIL_NOT_REQUESTED" });
      const now = new Date();
      checkRecipient(tx, communityId, email, now, current.id);
      const { token, values } = freshInvitation(communityId, now);
      tx.update(invitation).set({ revokedAt: now }).where(where).run();
      return { created: tx.insert(invitation).values({ ...values, email }).returning().get(), email, token };
    }, { behavior: "immediate" });
    return this.deliver(created, email, token);
  }

  // With Chat off or locked the preview says nothing about Chat, so the join page does not describe it.
  preview(accountId: string, token: string): InvitationPreview {
    const link = invitationByToken(this.db, token);
    requireEligibleRecipient(this.db, link, accountId, new Date());
    return projectPreview(link);
  }

  enrollmentPreview(token: string): InvitationPreview {
    const link = invitationByToken(this.db, token);
    requireEmailFreeInvitation(this.db, link, new Date());
    return projectPreview(link);
  }

  accept(accountId: string, token: string, acceptance: AcceptInvitation) {
    const { slug, communityId } = this.db.transaction((tx) => {
      const now = new Date();
      const link = invitationByToken(tx, token);
      this.acceptInTransaction(tx, link, accountId, acceptance, now);
      return { slug: link.slug, communityId: link.communityId };
    }, { behavior: "immediate" });
    this.wakeAfterAcceptance(communityId);
    return this.communities.summary(accountId, slug);
  }

  acceptInTransaction(tx: Transaction, link: InvitationLink, accountId: string, { displayName, guidelines }: AcceptInvitation, now: Date) {
    const account = requireEligibleRecipient(tx, link, accountId, now);
    const existing = tx.select({ id: membership.id }).from(membership).where(and(
      eq(membership.communityId, link.communityId), eq(membership.accountId, accountId),
    )).get();
    if (existing) throw new ConflictException({ code: "ALREADY_MEMBER" });
    if (account.email === null && tx.select({ id: membership.id }).from(membership)
      .where(eq(membership.accountId, accountId)).get() && !hasPasskey(tx, accountId)) {
      throw new ConflictException({ code: "RECOVERY_METHOD_REQUIRED" });
    }
    if (link.guidelines !== guidelines) throw new ConflictException({ code: "INVITATION_GUIDELINES_CHANGED" });
    assertDisplayNameAvailable(tx, link.communityId, displayName);
    const membershipId = randomUUID();
    tx.insert(membership).values({
      id: membershipId, communityId: link.communityId, accountId, displayName, role: "member", createdAt: now,
    }).run();
    recordSwitchingPrompt(tx, accountId, membershipId);
    // Each feature records what it keeps for a new member, even when its switch is off.
    this.lifecycle.joined(tx, { communityId: link.communityId, membershipId });
    recordCommunityActivity(tx, { communityId: link.communityId, kind: "member-joined", actorId: membershipId, subjectId: membershipId }, now);
    // The join notice follows the lifecycle so the newcomer sees it.
    if (featureEnabled(link.features, "join-notices")) {
      this.posts.post(tx, { id: link.communityId, ...link.features }, { kind: "member-joined", memberId: membershipId }, now);
    }
    const redeemed = tx.update(invitation).set({ acceptedAt: now }).where(pendingInvitation(link.id, now)).run();
    if (redeemed.changes !== 1) throw missing();
  }

  wakeAfterAcceptance(communityId: string) {
    this.posts.wake(communityId);
    this.wakeups.notify(communityId, "home");
  }

  private linkUrl(token: string) {
    return new URL("/invitations/" + token, this.config.origin).href;
  }

  private async deliver(row: typeof invitation.$inferSelect, email: string, token: string): Promise<BoundInvitation> {
    const where = eq(invitation.id, row.id);
    try {
      await this.mail.send({
        to: email,
        subject: "Your Folkstead invitation",
        text: "You’re invited to a community on Folkstead. Open this link to join, using this email address:\n\n" + this.linkUrl(token),
      });
    } catch {
      this.db.update(invitation).set({ deliveryStatus: "failed" }).where(where).run();
      throw new BadGatewayException({ code: "INVITATION_DELIVERY_FAILED" });
    }
    const current = this.db.update(invitation).set({ deliveryStatus: "sent" }).where(where).returning().get();
    return projectBound(current, email);
  }
}
