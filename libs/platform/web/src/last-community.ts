import { z } from "zod";

/** The community a member last opened on this device, tied to the account that opened it. */
const recordSchema = z.object({ account: z.string(), communityId: z.string() });

const storageKey = "folkstead.last-community.v1";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const normalize = (account: string) => account.trim().toLowerCase();

function defaultStore(): Store | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/** Storage that is unavailable or throws behaves as if nothing were remembered. */
function attempt<T>(storage: Store | undefined, action: (store: Store) => T): T | undefined {
  try {
    return storage ? action(storage) : undefined;
  } catch {
    return undefined;
  }
}

export function rememberLastCommunity(account: string, communityId: string, storage: Store | undefined = defaultStore()): void {
  attempt(storage, (store) => store.setItem(storageKey, JSON.stringify({ account: normalize(account), communityId })));
}

export function forgetLastCommunity(storage: Store | undefined = defaultStore()): void {
  attempt(storage, (store) => store.removeItem(storageKey));
}

/** The remembered community of this account. Another account's or an unreadable record is removed. */
export function rememberedCommunityId(account: string, storage: Store | undefined = defaultStore()): string | undefined {
  const raw = attempt(storage, (store) => store.getItem(storageKey));
  if (raw === null || raw === undefined) return undefined;
  let record: z.infer<typeof recordSchema> | undefined;
  try {
    const parsed = recordSchema.safeParse(JSON.parse(raw));
    record = parsed.success ? parsed.data : undefined;
  } catch {
    record = undefined;
  }
  if (record?.account === normalize(account)) return record.communityId;
  forgetLastCommunity(storage);
  return undefined;
}

/** The slug a launch opens: the remembered community, if it is still among the active ones. Otherwise it is forgotten. */
export function launchSlug(
  account: string,
  communities: readonly { id: string; slug: string }[],
  storage: Store | undefined = defaultStore(),
): string | undefined {
  const id = rememberedCommunityId(account, storage);
  if (id === undefined) return undefined;
  const slug = communities.find((entry) => entry.id === id)?.slug;
  if (slug === undefined) forgetLastCommunity(storage);
  return slug;
}
