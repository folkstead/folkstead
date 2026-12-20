import { APIError } from "better-auth/api";
import { and, eq, exists, gt, isNotNull, isNull, ne, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { MemberLifecycle } from "#platform/api";
import { community, memberPhoto, memberPhotoRemoval, memberReminder, membership, passkey, user } from "#platform/api/schema";
import type { AppDatabase } from "../db/database.js";
import { retireMeetupEvents } from "../notifications/meetup-push.js";
import {
  account, chatMessageReport, chatPhoto, directMessageReport, meetupPhotoReport, meetupPushEvent, session,
  verification,
} from "../db/schema.js";
import { deletionLedger } from "./deletion-ledger.js";
import type { DeletionReceipt } from "./deletion-ledger.js";

const deletedMember = "Deleted member";
const otherOwner = alias(membership, "other_owner");
type Transaction = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];
type Reader = Pick<AppDatabase, "select">;

export function deletionPassword(db: Reader, accountId: string) {
  return db.select({ password: account.password }).from(account).where(and(
    eq(account.userId, accountId), eq(account.providerId, "credential"), isNotNull(account.password),
  )).get()?.password;
}

function lastOwner(db: Reader, accountId: string) {
  return db.select({ id: membership.id }).from(membership).where(and(
    eq(membership.accountId, accountId), eq(membership.role, "owner"),
    notExists(db.select({ id: otherOwner.id }).from(otherOwner).innerJoin(user, eq(user.id, otherOwner.accountId)).where(and(
      eq(otherOwner.communityId, membership.communityId), eq(otherOwner.role, "owner"),
      eq(otherOwner.status, "active"), ne(otherOwner.accountId, accountId), eq(user.status, "active"),
    ))),
  )).get() !== undefined;
}

export function invalidDeletionProof() {
  return new APIError("UNAUTHORIZED", { code: "INVALID_DELETION_PROOF", message: "Verify your identity again." });
}

export class AccountDeletion {
  private readonly ledger: ReturnType<typeof deletionLedger>;

  constructor(private readonly db: AppDatabase, private readonly lifecycle: MemberLifecycle, databasePath: string, initialize: boolean) {
    this.ledger = deletionLedger(databasePath, initialize);
  }

  requireNoSoleOwnership(accountId: string, db: Reader = this.db) {
    if (lastOwner(db, accountId)) {
      throw new APIError("CONFLICT", { code: "LAST_COMMUNITY_OWNER", message: "Transfer ownership or close each community where you are the only owner before deleting your account." });
    }
  }

  options(accountId: string) {
    return {
      password: Boolean(deletionPassword(this.db, accountId)),
      passkey: this.db.select({ id: passkey.id }).from(passkey).where(eq(passkey.userId, accountId)).get() !== undefined,
      blocked: lastOwner(this.db, accountId),
    };
  }

  delete(accountId: string, sessionId: string, proof: { passwordHash: string } | { credentialId: string }) {
    this.db.transaction((tx) => {
      const current = tx.select({ id: session.id }).from(session).innerJoin(user, eq(user.id, session.userId)).where(and(
        eq(session.id, sessionId), eq(session.userId, accountId), gt(session.expiresAt, new Date()), eq(user.status, "active"),
      )).get();
      const valid = "passwordHash" in proof
        ? deletionPassword(tx, accountId) === proof.passwordHash
        : tx.select({ id: passkey.id }).from(passkey).where(and(
          eq(passkey.credentialID, proof.credentialId), eq(passkey.userId, accountId),
        )).get() !== undefined;
      if (!current || !valid) throw invalidDeletionProof();
      this.requireNoSoleOwnership(accountId, tx);
      const receipt = { accountId, profilePhotos: this.erase(tx, accountId) };
      // A successful commit can never get ahead of its durable receipt.
      this.ledger.record(receipt);
    }, { behavior: "immediate" });
  }

  replay() {
    let hasReceipts = false;
    for (const receipt of this.ledger.receipts()) {
      hasReceipts = true;
      this.db.transaction((tx) => {
        // An old snapshot may predate an ownership transfer that made deletion possible.
        if (lastOwner(tx, receipt.accountId)) throw new Error("Account deletion replay requires a snapshot with the completed ownership changes.");
        this.erase(tx, receipt.accountId);
        for (const photo of receipt.profilePhotos) this.queueRestoredProfilePhoto(tx, photo);
      }, { behavior: "immediate" });
    }
    if (!hasReceipts && this.db.select({ id: membership.id }).from(membership).where(and(
      isNull(membership.accountId), eq(membership.displayName, deletedMember),
    )).get()) throw new Error("The account deletion ledger is empty but the database contains deleted members.");
    // A file backup can be older than SQLite, so a restored file may have already been marked as removed.
    this.db.update(chatPhoto).set({ fileRemovedAt: null }).where(and(
      isNotNull(chatPhoto.fileRemovedAt), exists(this.db.select({ id: membership.id }).from(membership).where(and(
        eq(membership.communityId, chatPhoto.communityId), eq(membership.id, chatPhoto.uploaderId),
        isNull(membership.accountId), eq(membership.displayName, deletedMember),
      ))),
    )).run();
  }

  private erase(tx: Transaction, accountId: string): DeletionReceipt["profilePhotos"] {
    const person = tx.select({ email: user.email }).from(user).where(eq(user.id, accountId)).get();
    if (!person) return [];
    const members = tx.select({ id: membership.id, communityId: membership.communityId }).from(membership)
      .where(eq(membership.accountId, accountId)).all();
    const photos: DeletionReceipt["profilePhotos"] = [];
    const now = new Date();
    this.lifecycle.accountDeleted(tx, accountId);
    for (const { id, communityId } of members) {
      this.lifecycle.removed(tx, { membershipId: id, communityId });
      const photo = tx.delete(memberPhoto).where(and(eq(memberPhoto.communityId, communityId), eq(memberPhoto.membershipId, id)))
        .returning({ communityId: memberPhoto.communityId, storageKey: memberPhoto.storageKey }).get();
      if (photo) {
        photos.push(photo);
        tx.insert(memberPhotoRemoval).values(photo).onConflictDoNothing().run();
      }
      tx.delete(memberReminder).where(and(eq(memberReminder.communityId, communityId), eq(memberReminder.membershipId, id))).run();
      retireMeetupEvents(tx, and(eq(meetupPushEvent.communityId, communityId), or(
        eq(meetupPushEvent.actorId, id), eq(meetupPushEvent.recipientId, id),
      )), now);
      // A grouped reply alert belongs to the organizer but can include the deleted member's reply.
      const replyEvents = tx.select({ id: meetupPushEvent.id, actors: meetupPushEvent.replyActors }).from(meetupPushEvent)
        .where(and(eq(meetupPushEvent.communityId, communityId), eq(meetupPushEvent.kind, "reply"))).all();
      for (const { id: eventId, actors } of replyEvents) {
        if (!actors?.includes(id)) continue;
        const remaining = actors.filter((actorId) => actorId !== id);
        const event = and(eq(meetupPushEvent.communityId, communityId), eq(meetupPushEvent.id, eventId));
        if (remaining.length === 0) retireMeetupEvents(tx, event, now);
        else tx.update(meetupPushEvent).set({ replyActors: remaining }).where(event).run();
      }
      tx.update(chatPhoto).set({ discardedAt: now }).where(and(
        eq(chatPhoto.communityId, communityId), eq(chatPhoto.uploaderId, id), isNull(chatPhoto.discardedAt),
      )).run();
      tx.update(membership).set({
        accountId: null, displayName: deletedMember, role: "member", status: "revoked", createdAt: new Date(0),
        accessVersion: sql`${membership.accessVersion} + 1`, createOperationKey: null, createRequestFingerprint: null,
        lastActiveOn: null, showMemberSince: false, setupCompletedAt: null, setupSkippedSteps: null,
      }).where(and(eq(membership.communityId, communityId), eq(membership.id, id))).run();
    }

    tx.delete(verification).where(or(
      eq(verification.identifier, person.email), eq(verification.identifier, "folkstead-contact-email:" + accountId),
      and(sql`${verification.identifier} like 'demo:%'`, eq(verification.value, accountId)),
      and(sql`${verification.identifier} like 'reset-password:%'`, eq(verification.value, accountId)),
    )).run();
    for (const table of [chatMessageReport, directMessageReport, meetupPhotoReport]) {
      tx.update(table).set({ resolvedByStaffId: null }).where(eq(table.resolvedByStaffId, accountId)).run();
    }
    // SQLite cascades to credentials, passkeys, sessions, devices, and device jobs.
    tx.delete(user).where(eq(user.id, accountId)).run();
    return photos;
  }

  private queueRestoredProfilePhoto(tx: Transaction, photo: DeletionReceipt["profilePhotos"][number]) {
    if (tx.select({ id: community.id }).from(community).where(eq(community.id, photo.communityId)).get()
      && !tx.select({ id: memberPhoto.membershipId }).from(memberPhoto).where(eq(memberPhoto.storageKey, photo.storageKey)).get()) {
      tx.insert(memberPhotoRemoval).values(photo).onConflictDoNothing().run();
    }
  }
}
