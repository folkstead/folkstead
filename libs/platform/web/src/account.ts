import { accountChangedCode, accountHeader, accountQuery } from "@folkstead/contracts/account";

let account: string | undefined;
// Counts the times the tab forgot its account, so a late answer to an earlier request changes nothing.
let generation = 0;

/** Read before a request is sent, and given back with its answer. */
export function accountGeneration() {
  return generation;
}

/** Reloads the tab as whoever is signed in now. Tests spy on this instead of navigating. */
export const accountChange = { reload: () => { window.location.reload(); } };

/** Tab storage under this prefix belongs to the account that wrote it, and goes when the tab stops acting as it. */
const scopedPrefix = "folkstead:account:";

/** The start of every key an account keeps in this tab: the account comes first, so others' keys can be told apart. */
export function accountScopedStorageKey(accountId: string, name: string) {
  return scopedPrefix + encodeURIComponent(accountId) + ":" + name;
}

function clearAccountScopedStorage(keepAccountId?: string) {
  const kept = keepAccountId === undefined ? undefined : accountScopedStorageKey(keepAccountId, "");
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(scopedPrefix) && (kept === undefined || !key.startsWith(kept))) sessionStorage.removeItem(key);
    }
  } catch {
    // Without storage there was nothing to keep.
  }
}

/**
 * Remembers the first account this tab is told it is acting as; later answers never replace it. An answer for that
 * account also removes what other accounts left in this tab, and one that disagrees removes every account's.
 */
export function rememberAccount(response: Response, sentIn: number) {
  const answered = response.headers.get(accountHeader) ?? undefined;
  if (answered === undefined || sentIn !== generation) return;
  account ??= answered;
  clearAccountScopedStorage(answered === account ? account : undefined);
}

/** Forgets the account when this tab signs out or opens Sign in or Sign up. Never call it on a 401. */
export function forgetAccount() {
  generation += 1;
  account = undefined;
  clearAccountScopedStorage();
}

/** The remembered account as a request header, so the server can refuse a tab whose session now belongs to someone else. */
export function accountHeaders(): Record<string, string> {
  return account === undefined ? {} : { [accountHeader]: account };
}

/** Adds the remembered account to an event stream path, which cannot carry headers. */
export function withAccountQuery(path: string) {
  if (account === undefined) return path;
  return path + (path.includes("?") ? "&" : "?") + accountQuery + "=" + encodeURIComponent(account);
}

/** Reloads when the server says the session now belongs to a different account. Returns whether it did. */
export function reloadOnAccountChange(status: number, code: string | undefined) {
  if (status !== 409 || code !== accountChangedCode) return false;
  clearAccountScopedStorage();
  accountChange.reload();
  return true;
}
