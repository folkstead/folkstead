import { currentTermsVersion } from "#contracts/legal";
import { createHash, randomUUID } from "node:crypto";
import { ConflictException, HttpException, HttpStatus, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, count, eq, gt, inArray, isNull, lte } from "drizzle-orm";
import { invitation, invitationByToken, invitationEnrollment, InvitationsService, requireEmailFreeInvitation, requireInvitationRecipient, requirePendingInvitation } from "#invitations/api";
import type { AcceptInvitation } from "#invitations/contracts";
import { AUTH, DATABASE, findActivePlatformAccount, isPlaceholderEmail, placeholderEmail } from "#platform/api";
import type { Database } from "#platform/api";
import { user } from "#platform/api/schema";
import { account } from "../db/schema/auth.js";
import type { PlatformAuth } from "./auth.js";

const enrollmentLifetimeMs = 30 * 60_000;
const enrollmentsPerInvitation = 5;

interface EnrollmentKey {
  invitationToken: string;
  // The caller generates a random 32-byte key and keeps it for all retries.
  enrollmentKey: string;
}

function missingEnrollment() {
  return new NotFoundException({ code: "ENROLLMENT_NOT_FOUND" });
}

function keyHash(key: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(key)) throw missingEnrollment();
  return createHash("sha256").update(key).digest("hex");
}

function readEnrollment(db: Pick<Database, "select">, key: EnrollmentKey, now: Date) {
  const link = invitationByToken(db, key.invitationToken);
  const found = db.select({
    accountId: user.id, status: user.status, username: user.username,
    admittedAt: invitationEnrollment.admittedAt, passwordHash: account.password,
  }).from(invitationEnrollment)
    .innerJoin(user, eq(user.id, invitationEnrollment.accountId))
    .leftJoin(account, and(eq(account.userId, user.id), eq(account.providerId, "credential")))
    .where(and(
      eq(invitationEnrollment.keyHash, keyHash(key.enrollmentKey)),
      eq(invitationEnrollment.invitationId, link.id),
      gt(invitationEnrollment.expiresAt, now),
    )).get();
  if (!found) throw missingEnrollment();
  return { link, ...found };
}

function requireStaged(enrollment: ReturnType<typeof readEnrollment>, now: Date) {
  if (enrollment.status !== "staged" || enrollment.admittedAt) throw missingEnrollment();
  requirePendingInvitation(enrollment.link, now);
}

function purgeExpiredEnrollments(db: Pick<Database, "select" | "delete">, now: Date) {
  // Keep the operation keys until their invites expire. A late retry cannot
  // recreate an expired account under the same key.
  db.delete(user).where(and(eq(user.status, "staged"), inArray(user.id,
    db.select({ id: invitationEnrollment.accountId }).from(invitationEnrollment).where(lte(invitationEnrollment.expiresAt, now)),
  ))).run();
  db.delete(invitationEnrollment).where(inArray(invitationEnrollment.invitationId,
    db.select({ id: invitation.id }).from(invitation).where(lte(invitation.expiresAt, now)),
  )).run();
}

/** Internal registration only. Invitation and enrollment secrets must stay out of logs. */
@Injectable()
export class InvitationEnrollment {
  private passwordOperations = 0;

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(AUTH) private readonly auth: PlatformAuth,
    @Inject(InvitationsService) private readonly invitations: InvitationsService,
  ) {}

  onModuleInit() {
    this.db.transaction((tx) => { purgeExpiredEnrollments(tx, new Date()); }, { behavior: "immediate" });
  }

  reserve(key: EnrollmentKey, emailFree = false) {
    const enrollmentHash = keyHash(key.enrollmentKey);
    this.db.transaction((tx) => {
      const now = new Date();
      const link = invitationByToken(tx, key.invitationToken);
      const previous = tx.select().from(invitationEnrollment).where(eq(invitationEnrollment.keyHash, enrollmentHash)).get();
      if (previous) {
        if (previous.invitationId !== link.id || !previous.accountId || previous.expiresAt <= now) throw missingEnrollment();
        if (emailFree && previous.admittedAt) return;
        if (emailFree) requireEmailFreeInvitation(tx, link, now);
        else requirePendingInvitation(link, now);
        return;
      }
      if (emailFree) requireEmailFreeInvitation(tx, link, now);
      else requirePendingInvitation(link, now);

      const recent = tx.select({ total: count() }).from(invitationEnrollment).where(and(
        eq(invitationEnrollment.invitationId, link.id), gt(invitationEnrollment.expiresAt, now),
      )).get();
      if (recent && recent.total >= enrollmentsPerInvitation) {
        throw new HttpException({ code: "ENROLLMENT_LIMIT_REACHED" }, HttpStatus.TOO_MANY_REQUESTS);
      }

      purgeExpiredEnrollments(tx, now);
      const accountId = randomUUID();
      tx.insert(user).values({
        id: accountId, name: "New account", email: placeholderEmail(accountId), status: "staged",
        createdAt: now, updatedAt: now,
      }).run();
      tx.insert(invitationEnrollment).values({
        keyHash: enrollmentHash, invitationId: link.id, accountId,
        expiresAt: new Date(Math.min(now.getTime() + enrollmentLifetimeMs, link.expiresAt.getTime())),
      }).run();
    }, { behavior: "immediate" });
  }

  async writeInitialPassword(key: EnrollmentKey, password: string, retry = false) {
    const { password: passwords } = await this.auth.$context;
    if (password.length < passwords.config.minPasswordLength || password.length > passwords.config.maxPasswordLength) {
      throw new HttpException({ code: "INVALID_PASSWORD_LENGTH" }, HttpStatus.BAD_REQUEST);
    }
    const checkedAt = new Date();
    const checked = readEnrollment(this.db, key, checkedAt);
    if (retry && checked.passwordHash) return;
    requireStaged(checked, checkedAt);
    const passwordHash = await passwords.hash(password);

    this.db.transaction((tx) => {
      const now = new Date();
      // Hashing can finish after another attempt admits the account. Resolve
      // the enrollment again in the same transaction as the credential write.
      const enrollment = readEnrollment(tx, key, now);
      if (retry && enrollment.passwordHash) return;
      requireStaged(enrollment, now);
      if (enrollment.passwordHash) throw new ConflictException({ code: "INITIAL_CREDENTIAL_EXISTS" });
      tx.insert(account).values({
        id: randomUUID(), accountId: enrollment.accountId, userId: enrollment.accountId,
        providerId: "credential", password: passwordHash, createdAt: now, updatedAt: now,
      }).run();
    }, { behavior: "immediate" });
  }

  // Only trusted application code can supply a verified address. Passing null
  // requires an unbound link and a community that allows email-free admission.
  async admit(key: EnrollmentKey, password: string, verifiedRecipientEmail: string | null, acceptance: AcceptInvitation, username?: string) {
    const email = verifiedRecipientEmail?.toLowerCase() ?? null;
    if (email !== null && isPlaceholderEmail(email)) throw missingEnrollment();
    const { password: passwords } = await this.auth.$context;
    const checked = readEnrollment(this.db, key, new Date());
    requireInvitationRecipient(checked.link, email);
    if (!checked.passwordHash || password.length > passwords.config.maxPasswordLength
      || !await passwords.verify({ hash: checked.passwordHash, password })) throw missingEnrollment();

    const result = this.db.transaction((tx) => {
      const now = new Date();
      const enrollment = readEnrollment(tx, key, now);
      const { accountId, link } = enrollment;
      requireInvitationRecipient(link, email);
      if (accountId !== checked.accountId || enrollment.passwordHash !== checked.passwordHash) throw missingEnrollment();
      if (enrollment.admittedAt) {
        const active = findActivePlatformAccount(tx, accountId);
        if (!active || (username === undefined ? active.email !== email : enrollment.username !== username)) throw missingEnrollment();
        return { accountId, communityId: link.communityId, slug: link.slug };
      }
      requireStaged(enrollment, now);
      if (username !== undefined) {
        requireEmailFreeInvitation(tx, link, now);
        if (tx.select({ id: user.id }).from(user).where(eq(user.username, username)).get()) {
          throw new ConflictException({ code: "USERNAME_TAKEN", fieldErrors: { username: ["Choose another username."] } });
        }
      }
      if (email !== null && tx.select({ id: user.id }).from(user).where(eq(user.email, email)).get()) {
        throw new ConflictException({ code: "EMAIL_ALREADY_REGISTERED" });
      }
      const activated = tx.update(user).set({
        termsVersion: currentTermsVersion, termsAcceptedAt: now, status: "active", email: email ?? placeholderEmail(accountId), emailVerified: email !== null, emailFree: email === null, updatedAt: now,
        ...(username === undefined ? {} : { username }),
      })
        .where(and(eq(user.id, accountId), eq(user.status, "staged"))).run();
      if (activated.changes !== 1) throw missingEnrollment();
      this.invitations.acceptInTransaction(tx, link, accountId, acceptance, now);
      const admitted = tx.update(invitationEnrollment).set({ admittedAt: now }).where(and(
        eq(invitationEnrollment.keyHash, keyHash(key.enrollmentKey)),
        eq(invitationEnrollment.accountId, accountId), isNull(invitationEnrollment.admittedAt),
      )).run();
      if (admitted.changes !== 1) throw missingEnrollment();
      return { accountId, communityId: link.communityId, slug: link.slug };
    }, { behavior: "immediate" });
    this.invitations.wakeAfterAcceptance(result.communityId);
    return result;
  }

  async register(key: EnrollmentKey, username: string, password: string, acceptance: AcceptInvitation) {
    // The invitation limits new reservations. Bound simultaneous hashing even when
    // clients retry a valid reservation or use different invitations.
    if (this.passwordOperations >= 4) {
      throw new HttpException({ code: "ENROLLMENT_LIMIT_REACHED" }, HttpStatus.TOO_MANY_REQUESTS);
    }
    this.passwordOperations++;
    try {
      this.reserve(key, true);
      await this.writeInitialPassword(key, password, true);
      const { slug } = await this.admit(key, password, null, acceptance, username);
      return { slug };
    } finally {
      this.passwordOperations--;
    }
  }
}
