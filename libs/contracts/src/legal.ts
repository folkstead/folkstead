import { z } from "zod";

export const currentTermsVersion = "1";
export const termsSummary = "These are Folkstead’s first terms. They cover who can join, how community information stays separate and how to delete your account.";
export const termsRequiredCode = "TERMS_ACCEPTANCE_REQUIRED";
export const reviewTermsPath = "/review-terms";
export const termsReviewSchema = z.object({
  version: z.string(), summary: z.string(), terms: z.string(), privacy: z.string(),
  accepted: z.boolean(), deletesOnDecline: z.boolean(),
});

export const legalDetails = {
  operatorLegalName: "[Operator legal name]",
  governingLaw: "[Governing law]",
  effectiveDate: "[Effective date]",
  privacyEmail: "privacy@folkstead.app",
} as const;

export const legalPages = {
  terms: { path: "/terms", title: "Terms of Service" },
  privacy: { path: "/privacy", title: "Privacy Policy" },
  deletion: { path: "/account-deletion", title: "How to Delete Your Account" },
} as const;

export const ageConfirmationLabel = "I’m 18 or older";
export const ageConfirmationError = "Confirm you’re 18 or older to create an account.";
