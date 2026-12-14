import type { SyntheticChatHistory } from "./chat-history-fixture.js";
import type { SyntheticMeetupHistory } from "./synthetic-meetups.js";

export interface SyntheticMember {
  id: number;
  username: string;
  email: string | null;
  displayName: string;
  operator: boolean;
  admin: boolean;
  active: boolean;
  hasPassword: boolean;
  googleSubject: string | null;
  acceptedTerms: boolean;
}

export type ReferenceKind = "sessions" | "accessLinks" | "weeklySchedules" | "datedSchedules" | "scheduleExceptions";

export interface SyntheticReference {
  kind: ReferenceKind;
  id: number;
  memberIds: readonly number[];
}

export interface SyntheticCommunity {
  slug: string;
  name: string;
  members: readonly SyntheticMember[];
  references: readonly SyntheticReference[];
  meetupHistory?: SyntheticMeetupHistory;
  chatHistory?: SyntheticChatHistory;
}

export const fixtureInstant = new Date("2026-01-05T12:00:00.000Z");

function member(id: number, prefix: string, fields: Partial<SyntheticMember> = {}): SyntheticMember {
  return {
    id, username: `${prefix}-${id}`, email: null, displayName: `Synthetic member ${id}`,
    operator: false, admin: false, active: true, hasPassword: true, googleSubject: null, acceptedTerms: false,
    ...fields,
  };
}

export function identityFixture(variant: "first" | "second" = "first"): SyntheticCommunity {
  return {
    slug: `synthetic-identities-${variant}`,
    name: "Synthetic identities",
    members: [
      member(1, variant, { operator: true, admin: true, hasPassword: false, acceptedTerms: true }),
      member(4, variant, { admin: true, active: false, email: `${variant}-4@example.test` }),
      member(7, variant, { admin: true }),
      member(10, variant, { hasPassword: false, googleSubject: `synthetic-${variant}-subject` }),
    ],
    references: [
      { kind: "sessions", id: 1, memberIds: [1] },
      { kind: "accessLinks", id: 1, memberIds: [1, 4] },
      { kind: "weeklySchedules", id: 1, memberIds: [4] },
      { kind: "datedSchedules", id: 1, memberIds: [10] },
    ],
  };
}

// Shape of the pinned crew-demo member seed, with replacement identities and no generated auth material.
export function crewDemoFixture(): SyntheticCommunity {
  const weeklyCounts = [2, 2, 3, 2, 2, 2, 3, 2, 1, 2, 2, 3, 1, 1, 2, 1, 1, 1, 1, 1];
  const emailMembers = new Set([1, 2, 5, 7, 9, 11, 18]);
  const members = weeklyCounts.map((_, index) => {
    const id = index + 1;
    return member(id, "crew-demo", { admin: id === 1, active: id !== 20, email: emailMembers.has(id) ? `crew-demo-${id}@example.test` : null });
  });
  let weeklyId = 0;
  const references: SyntheticReference[] = weeklyCounts.flatMap((size, index) => Array.from(
    { length: size }, () => ({ kind: "weeklySchedules", id: ++weeklyId, memberIds: [index + 1] }),
  ));
  for (const id of [13, 14, 15, 16, 17]) references.push({ kind: "datedSchedules", id, memberIds: [id] });
  for (const id of [6, 10]) references.push({ kind: "scheduleExceptions", id, memberIds: [id] });
  return { slug: "synthetic-crew-demo", name: "Synthetic Crew Demo", members, references };
}
