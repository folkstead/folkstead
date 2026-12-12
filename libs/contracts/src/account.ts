/** Carries the account ID a tab last saw, so the server can refuse a request from a tab whose session now belongs to someone else. */
export const accountHeader = "x-folkstead-account";
/** The same claim as a query parameter, for event streams, which cannot set headers. */
export const accountQuery = "account";
/** The error code of the 409 that refuses a request whose claimed account is not the signed-in one. */
export const accountChangedCode = "ACCOUNT_CHANGED";
