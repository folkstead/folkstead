import { z } from "zod";

const linkSchema = z.object({
  account: z.string(), communityId: z.string(), meetupId: z.string(), eventId: z.string(), startAt: z.number(), url: z.string(), fingerprint: z.string(),
});

export type CalendarLink = z.infer<typeof linkSchema>;

/** One account's remembered phone calendar events. Other accounts' links are never read, changed, or removed. */
export type LinkStore = {
  list(): CalendarLink[];
  find(communityId: string, meetupId: string): CalendarLink | undefined;
  /** Inserts or replaces by (account, communityId, meetupId). Throws when the link could not be remembered. */
  save(link: Omit<CalendarLink, "account">): void;
  forget(communityId: string, meetupId: string): void;
};

const storageKey = "folkstead.device-calendar.v1";

function readAll(storage: Pick<Storage, "getItem">): CalendarLink[] {
  try {
    const raw = storage.getItem(storageKey);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry: unknown) => {
      const result = linkSchema.safeParse(entry);
      return result.success ? [result.data] : [];
    });
  } catch {
    return [];
  }
}

/** Keeps links in one storage key shared by every account that used this device. */
export function createLinkStore(storage: Pick<Storage, "getItem" | "setItem">, account: string): LinkStore {
  const owner = account.trim().toLowerCase();
  const mine = (link: CalendarLink) => link.account === owner;
  const same = (communityId: string, meetupId: string) => (link: CalendarLink) =>
    mine(link) && link.communityId === communityId && link.meetupId === meetupId;
  const write = (links: CalendarLink[]) => storage.setItem(storageKey, JSON.stringify(links));
  return {
    list: () => readAll(storage).filter(mine),
    find: (communityId, meetupId) => readAll(storage).find(same(communityId, meetupId)),
    save(link) {
      const matches = same(link.communityId, link.meetupId);
      write([...readAll(storage).filter((entry) => !matches(entry)), { ...link, account: owner }]);
    },
    forget(communityId, meetupId) {
      const matches = same(communityId, meetupId);
      write(readAll(storage).filter((entry) => !matches(entry)));
    },
  };
}
