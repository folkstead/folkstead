export const currentTermsVersion = "1";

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
