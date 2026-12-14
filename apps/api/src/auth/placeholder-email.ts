const placeholderDomain = "@folkstead.placeholder.invalid";

export function placeholderEmail(accountId: string) {
  return accountId + placeholderDomain;
}

export function isPlaceholderEmail(email: string) {
  return email.trim().toLowerCase().endsWith(placeholderDomain);
}
