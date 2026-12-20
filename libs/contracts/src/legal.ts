export const currentTermsVersion = "1";

export const legalDetails: {
  readonly operatorLegalName: string | null;
  readonly governingLaw: string | null;
  readonly effectiveDate: string | null;
  readonly privacyEmail: string;
} = {
  operatorLegalName: null,
  governingLaw: null,
  effectiveDate: null,
  privacyEmail: "privacy@folkstead.app",
};

export const legalPages = {
  terms: { path: "/terms", title: "Terms of Service" },
  privacy: { path: "/privacy", title: "Privacy Policy" },
  deletion: { path: "/account-deletion", title: "How to Delete Your Account" },
} as const;

export const ageConfirmationLabel = "I’m 18 or older";
export const ageConfirmationError = "Confirm you’re 18 or older to create an account.";
