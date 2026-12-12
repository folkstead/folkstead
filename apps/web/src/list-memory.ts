/**
 * How many rows each list last showed, so its skeleton can take the same space. In memory only: it holds counts, never
 * content. Platform lists (the dashboard, the switcher) are keyed by name; community lists are also scoped to one community,
 * and moving to another community or signing out clears them.
 */
const platform = new Map<string, number>();
const community = new Map<string, number>();
let communityId: string | undefined;
const typicalCount = 3;
const largestCount = 10;

function store(scope: string | undefined) {
  if (scope === undefined) return platform;
  if (scope !== communityId) {
    community.clear();
    communityId = scope;
  }
  return community;
}

/** The rows to show in a skeleton: what the list last showed (at least 1), else its server limit, else a typical few. */
export function skeletonCount(list: string, scope: string | undefined, limit?: number) {
  const known = store(scope).get(list);
  if (known !== undefined) return Math.min(Math.max(known, 1), largestCount);
  return Math.min(limit ?? typicalCount, largestCount);
}

/** Records how many rows a list just showed. Pass the community id for a community list. */
export function rememberCount(list: string, scope: string | undefined, count: number) {
  store(scope).set(list, count);
}

/** Forgets every count, for sign-out and a changed session. */
export function clearListMemory() {
  platform.clear();
  community.clear();
  communityId = undefined;
}
