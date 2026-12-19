/** Carries the account ID a tab last saw, so the server can refuse a request from a tab whose session now belongs to someone else. */
export const accountHeader = "x-folkstead-account";
/** The same claim as a query parameter, for event streams, which cannot set headers. */
export const accountQuery = "account";
/** The error code of the 409 that refuses a request whose claimed account is not the signed-in one. */
export const accountChangedCode = "ACCOUNT_CHANGED";
import { z } from "zod";

export const deleteAccountPasskeyHeader = "x-folkstead-delete-account";
export const accountDeletionOptionsSchema = z.object({ password: z.boolean(), passkey: z.boolean(), blocked: z.boolean() });

export const usernameSchema = z.string().max(128).transform((name) => name.normalize("NFKC").trim().toLowerCase())
  .pipe(z.string().min(3).max(32).regex(/^[a-z0-9_-]+$/, "Use 3–32 letters, numbers, dashes, or underscores."));
export const newPasswordSchema = z.string().min(8).max(128);
export const reservedEmailDomain = "@folkstead.placeholder.invalid";
export const contactEmailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254))
  .refine((email) => !email.endsWith(reservedEmailDomain), "Enter a valid email address.");
export const signInStatusSchema = z.object({ status: z.literal(true) });
export const signInSettingsSchema = z.object({ username: z.string().nullable(), email: z.email().nullable() });
export const communityPasswordResetLinkSchema = z.strictObject({ url: z.url(), expiresAt: z.iso.datetime() });
export const communityPasswordResetSchema = z.strictObject({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/), password: newPasswordSchema });
export const passwordResetNoticeSchema = z.strictObject({ noticeId: z.uuid() });
export const accountSessionSchema = z.object({
  id: z.string().min(1),
  email: z.email().nullable(),
  useAccountIdForStorage: z.literal(true).optional(),
  passwordResetNotice: z.uuid().optional(),
});
