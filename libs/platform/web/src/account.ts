import { accountChangedCode, accountHeader, accountQuery } from "@folkstead/contracts/account";

let account: string | undefined;

/** Reloads the tab as whoever is signed in now. Tests spy on this instead of navigating. */
export const accountChange = { reload: () => { window.location.reload(); } };

/** Remembers the first account this tab is told it is acting as; later answers never replace it. */
export function rememberAccount(response: Response) {
  if (account === undefined) account = response.headers.get(accountHeader) ?? undefined;
}

/** Forgets the account when this tab signs out or opens Sign in or Sign up. Never call it on a 401. */
export function forgetAccount() {
  account = undefined;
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
  accountChange.reload();
  return true;
}
