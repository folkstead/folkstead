import { isNative, onDemand, useOnDemand } from "#platform/web";

/** The phone calendar sync, which only the native app runs. The web app never downloads it. */
const calendarSync = onDemand(() => import("./device-calendar/use-device-calendar"));

/** Runs the downloaded hook, which is the same function on every render. */
function SyncOnOpen({ account, useSync }: { account: string; useSync: (account: string | undefined) => void }) {
  useSync(account);
  return null;
}

/**
 * The shell runs this for the signed-in account: in the native app it brings phone calendar events up to date when the
 * app opens or returns to the foreground. It downloads the sync only once an account is signed in there.
 */
export function MeetupsAccountWork({ account }: { account: string | undefined }) {
  const sync = useOnDemand(isNative && account !== undefined ? calendarSync : undefined);
  return sync === undefined || account === undefined ? null : <SyncOnOpen account={account} useSync={sync.useCalendarSyncOnOpen} />;
}
