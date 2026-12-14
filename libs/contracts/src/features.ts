import { z } from "zod";

export const featureIds = ["members-directory", "available-to-call", "discussions", "discussion-photos", "meetups", "find-a-time", "meetup-feedback", "meetup-photos", "attendee-names", "chat", "announcements", "direct-messages", "direct-message-photos", "chat-photos", "join-notices", "attendance-notices", "celebrations", "daily-tip", "daily-roundup"] as const;
export type FeatureId = (typeof featureIds)[number];
export const featureIdSchema = z.enum(featureIds);
export const featureModeSchema = z.enum(["on", "off"]);
export type FeatureMode = z.infer<typeof featureModeSchema>;

// Both plans include every feature until pricing is decided; the names are placeholders that only staff see.
export const planIds = ["standard", "plus"] as const;
export type PlanId = (typeof planIds)[number];
export const planIdSchema = z.enum(planIds);
export const defaultPlan: PlanId = "standard";
export const planRecords: readonly { id: PlanId; title: string }[] = [
  { id: "standard", title: "Standard" },
  { id: "plus", title: "Plus" },
];

/** What a feature, or an always-on area, adds to shared screens. Code (a route, a card's component, a count's query) is attached by id in the web or API layer. */
export interface FeatureContributions {
  tab?: { label: string; path: string };
  /** Cards on Home, in the order shown within each slot: a panel of its own, a section of the grouped panel, or an action beside Purpose and Guidelines. */
  homeCards?: readonly { id: string; slot: "main" | "grouped" | "aside" }[];
  /** Counts unread items: shown on its tab and added to the community's total in the switcher. */
  unread?: true;
  /** A badge beside a member’s name in the directory and on their profile, drawn from this label (Slice 2). */
  badge?: { label: string };
}

/** One record per optional feature. Tabs, Home, the Features page, and on-demand loading are built from these. */
export interface FeatureRecordOf<Id extends string> {
  id: Id;
  /** The feature this one nests under, to any depth. Off above hides everything beneath; each keeps its own choice. */
  parent: Id | null;
  /** Where a top-level feature is listed on the Features page. A sub-feature is listed under its parent. */
  group: "main" | "extra";
  /** The choice a community has until its owner makes one. */
  default: FeatureMode;
  /** The plans that include it. Every feature is on every plan until pricing is decided (built in Slice 6). */
  plans: "all" | readonly string[];
  /** Omit for a released feature. `false` holds it back everywhere as "Coming soon" until staff make it available to chosen communities. */
  released?: boolean;
  /** Features that must be in effect for this one to be: while one is off or locked, this one is left out as under an off parent, and keeps its own choice. */
  requires: readonly Id[];
  /** What it adds to shared screens: a tab, Home cards, and unread totals (Slice 3); Slice 2 adds badges. */
  contributes: FeatureContributions;
  title: string;
  summary: string;
  whenOff: string;
}
export type FeatureRecord = FeatureRecordOf<FeatureId>;

export const featureRecords: readonly FeatureRecord[] = [{
  id: "members-directory",
  parent: null,
  group: "main",
  default: "on",
  plans: "all",
  requires: [],
  contributes: { tab: { label: "Members", path: "members" } },
  title: "Members Directory",
  summary: "A list of everyone in the community, with a link to each member’s profile.",
  whenOff: "Members no longer see the Members tab or the list of members. Profiles still open from Chat and Meetups.",
}, {
  id: "available-to-call",
  parent: null,
  group: "extra",
  default: "off",
  plans: "all",
  requires: [],
  contributes: { badge: { label: "Available to call" } },
  title: "Available to Call",
  summary: "Members can show a badge by their name during their usual free times, without showing the times.",
  whenOff: "Members no longer see Available to call badges or the setting on Edit Profile. Each member’s choice is kept.",
}, {
  id: "discussions",
  parent: null,
  group: "main",
  default: "on",
  plans: "all",
  requires: [],
  contributes: { tab: { label: "Discussions", path: "conversations" }, homeCards: [{ id: "discussions-link", slot: "aside" }] },
  title: "Discussions",
  summary: "Topics that members start, reply to, and settle with an outcome.",
  whenOff: "Members no longer see the Discussions tab, its topics, or their replies. A Chat message that linked a discussion says it is no longer available.",
}, {
  id: "discussion-photos",
  parent: "discussions",
  group: "main",
  default: "on",
  plans: "all",
  requires: [],
  contributes: {},
  title: "Photos in Discussions",
  summary: "Members can add a photo to a topic or a reply.",
  whenOff: "Members can’t add photos to Discussions, and photos already posted are hidden.",
}, {
  id: "meetups",
  parent: null,
  group: "main",
  default: "on",
  plans: "all",
  requires: [],
  contributes: {
    tab: { label: "Meetups", path: "meetups" },
    homeCards: [{ id: "next-meetup", slot: "main" }, { id: "meetup-updates", slot: "main" }, { id: "quick-invites", slot: "main" }, { id: "needs-your-reply", slot: "grouped" },
      { id: "ideas-gaining-interest", slot: "grouped" }],
  },
  title: "Meetups",
  summary: "Members propose a meetup, reply Yes, Maybe, or No, and see what’s coming up.",
  whenOff: "Members no longer see the Meetups tab, their meetups on Home and the Communities Dashboard, or Meetup cards and attendance notices in Chat. Phone calendar events stop updating.",
}, {
  id: "find-a-time",
  parent: "meetups",
  group: "main",
  default: "on",
  plans: "all",
  requires: [],
  contributes: {},
  title: "Find a Time",
  summary: "An organizer offers a few times and members vote before the meetup is proposed.",
  whenOff: "Members can’t start or vote in a time poll, and open polls are hidden.",
}, {
  id: "meetup-feedback",
  parent: "meetups",
  group: "main",
  default: "on",
  plans: "all",
  requires: [],
  contributes: {},
  title: "Private Feedback",
  summary: "After a meetup, someone who replied can send the organizer a private note.",
  whenOff: "Members can’t send or read private feedback. Notes already sent are kept.",
}, {
  id: "meetup-photos",
  parent: "meetups",
  group: "main",
  default: "on",
  plans: "all",
  requires: [],
  contributes: {},
  title: "Meetup Photos",
  summary: "Invited members can share photos once a confirmed meetup starts.",
  whenOff: "Meetup photos are hidden in Meetups and Community Chat. Existing reports stay available for review.",
}, {
  id: "attendee-names",
  parent: "meetups",
  group: "main",
  default: "on",
  plans: "all",
  requires: [],
  contributes: {},
  title: "Attendee Names",
  summary: "A meetup lists who is coming, for members who choose to show their name.",
  whenOff: "Meetups and attendance notices in Chat show how many are coming but name nobody. Each member’s choice is kept.",
}, {
  id: "chat",
  parent: null,
  group: "main",
  default: "on",
  plans: "all",
  requires: [],
  contributes: { tab: { label: "Chat", path: "chat" }, homeCards: [{ id: "unread-feeds", slot: "grouped" }], unread: true },
  title: "Chat",
  summary: "Community Chat, Announcements, and direct messages between members.",
  whenOff: "Members no longer see the Chat tab, Community Chat, Announcements, or direct messages, and get no unread counts, sounds, or notifications from them. Automatic posts pause.",
}, {
  id: "announcements",
  parent: "chat",
  group: "main",
  default: "on",
  plans: "all",
  requires: [],
  contributes: {},
  title: "Announcements",
  summary: "A feed for community news from the owner and admins with permission to post.",
  whenOff: "Members no longer see Announcements or its posts, and get no unread counts or notifications from it. Nobody can post there.",
}, {
  id: "direct-messages",
  parent: "chat",
  group: "main",
  default: "on",
  plans: "all",
  requires: [],
  contributes: {},
  title: "Direct Messages",
  summary: "Private conversations between two members. You can’t see who messages whom.",
  whenOff: "Members no longer see their conversations or the Message action on a profile, and get no unread counts or notifications from them. Blocks stay in force, and reports already made stay open for review.",
}, {
  id: "direct-message-photos",
  parent: "direct-messages",
  group: "main",
  default: "on",
  plans: "all",
  requires: [],
  contributes: {},
  title: "Photos in Direct Messages",
  summary: "Members can send a photo in a direct message.",
  whenOff: "Members can’t send photos in direct messages, and photos already sent are hidden.",
}, {
  id: "chat-photos",
  parent: "chat",
  group: "main",
  default: "on",
  plans: "all",
  requires: [],
  contributes: {},
  title: "Photos in Community Chat",
  summary: "Members can send a photo in Community Chat.",
  whenOff: "Members can’t send photos in Community Chat, and photos already sent are hidden. Photos in Announcements are not affected.",
}, {
  id: "join-notices",
  parent: "chat",
  group: "main",
  default: "on",
  plans: "all",
  requires: [],
  contributes: {},
  title: "Join Notices",
  summary: "Community Chat posts a notice when someone joins.",
  whenOff: "No notice is posted when someone joins, and notices already posted are hidden.",
}, {
  id: "attendance-notices",
  parent: "chat",
  group: "main",
  default: "on",
  plans: "all",
  requires: ["meetups"],
  contributes: {},
  title: "Attendance Notices",
  summary: "Community Chat posts a notice when someone says Yes to a meetup. It names them only if they chose to show their name.",
  whenOff: "No notice is posted when someone says Yes to a meetup, and notices already posted are hidden.",
}, {
  id: "celebrations",
  parent: "chat",
  group: "main",
  default: "off",
  plans: "all",
  requires: [],
  contributes: {},
  title: "Celebrations",
  summary: "Community Chat posts a card on a member’s milestones in a date you choose under Celebrations in Admin. Only members who turn it on for themselves are celebrated.",
  whenOff: "No celebration is posted, and cards already posted are hidden. The date you chose and each member’s choice are kept.",
}, {
  id: "daily-tip",
  parent: "chat",
  group: "main",
  default: "off",
  plans: "all",
  requires: [],
  contributes: {},
  title: "Daily Tip",
  summary: "Community Chat posts one tip a day in your community’s time zone.",
  whenOff: "Daily tips stop posting, and cards already posted are hidden.",
}, {
  id: "daily-roundup",
  parent: "chat",
  group: "main",
  default: "off",
  plans: "all",
  requires: ["meetups"],
  contributes: {},
  title: "Daily Roundup",
  summary: "Community Chat posts the day’s plans at the hour you choose.",
  whenOff: "Daily roundups stop posting, and cards already posted are hidden.",
}];

export function ownerOnlyFeature(id: string) {
  return id === "daily-tip" || id === "daily-roundup";
}

/** The owner's stored choices; a feature with none uses its record's default. */
export type FeatureSwitches = Partial<Record<FeatureId, FeatureMode>>;

/** Tolerant: a retired feature's key or a damaged value must never break a community. */
export function parseFeatureSwitches(stored: unknown): FeatureSwitches {
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return {};
  const switches: FeatureSwitches = {};
  for (const id of featureIds) {
    if (!Object.hasOwn(stored, id)) continue;
    const mode = featureModeSchema.safeParse(Reflect.get(stored, id));
    if (mode.success) switches[id] = mode.data;
  }
  return switches;
}

/** What staff decide for one community and one feature. A feature with none follows the community's plan. */
export const featureAvailabilitySchema = z.enum(["follow", "available", "unavailable"]);
export type FeatureAvailability = z.infer<typeof featureAvailabilitySchema>;
export const featureAvailabilityLabels: Record<FeatureAvailability, string> = {
  follow: "Follow plan",
  available: "Available",
  unavailable: "Not available",
};

/** The stored form; a missing key means "follow". */
export type FeatureAvailabilities = Partial<Record<FeatureId, FeatureAvailability>>;

/** Tolerant like parseFeatureSwitches; a stored "follow" is dropped. */
export function parseFeatureAvailability(stored: unknown): FeatureAvailabilities {
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return {};
  const availability: FeatureAvailabilities = {};
  for (const id of featureIds) {
    if (!Object.hasOwn(stored, id)) continue;
    const value = featureAvailabilitySchema.safeParse(Reflect.get(stored, id));
    if (value.success && value.data !== "follow") availability[id] = value.data;
  }
  return availability;
}

/** Why a feature is out of the owner's hands: not released yet, or not in the community's plan. */
export const featureLockSchema = z.enum(["release", "plan"]);
export type FeatureLock = z.infer<typeof featureLockSchema>;
export const featureLockReasons: Record<FeatureLock, string> = {
  release: "Coming soon",
  plan: "Not included in your plan",
};

export type FeatureAccess<Id extends string = FeatureId> = { plan: string; availability: Partial<Record<Id, FeatureAvailability>> };

/** The feature's own lock, not its ancestors'. */
export function featureLock(id: FeatureId, access: FeatureAccess): FeatureLock | null;
export function featureLock<Id extends string>(id: Id, access: FeatureAccess<Id>, records: readonly FeatureRecordOf<Id>[]): FeatureLock | null;
export function featureLock(id: string, access: FeatureAccess<string>, records: readonly FeatureRecordOf<string>[] = featureRecords): FeatureLock | null {
  const record = records.find((candidate) => candidate.id === id);
  if (record === undefined) return "release";
  const availability = access.availability[id] ?? "follow";
  if (availability === "available") return null;
  if (availability === "unavailable") return record.released === false ? "release" : "plan";
  if (record.released === false) return "release";
  if (record.plans !== "all" && !record.plans.includes(access.plan)) return "plan";
  return null;
}

type Choices<Id extends string> = Partial<Record<Id, FeatureMode>>;

export function featureChoice(switches: FeatureSwitches, id: FeatureId): FeatureMode;
export function featureChoice<Id extends string>(switches: Choices<Id>, id: Id, records: readonly FeatureRecordOf<Id>[]): FeatureMode;
export function featureChoice(switches: Choices<string>, id: string, records: readonly FeatureRecordOf<string>[] = featureRecords): FeatureMode {
  return switches[id] ?? records.find((record) => record.id === id)?.default ?? "off";
}

/** Features that are on and not locked, and whose every ancestor and every feature they require is too, in record order. */
export function effectiveFeatures(switches: FeatureSwitches): FeatureId[];
export function effectiveFeatures<Id extends string>(switches: Choices<Id>, records: readonly FeatureRecordOf<Id>[], access?: FeatureAccess<Id>): Id[];
export function effectiveFeatures(
  switches: Choices<string>,
  records: readonly FeatureRecordOf<string>[] = featureRecords,
  access: FeatureAccess<string> = { plan: defaultPlan, availability: {} },
): string[] {
  const byId = new Map(records.map((record) => [record.id, record]));
  // `visiting` guards against a cycle: a feature that depends on itself is never in effect.
  const on = (id: string | null, visiting: ReadonlySet<string>): boolean => {
    if (id === null) return true;
    const record = byId.get(id);
    if (record === undefined || visiting.has(id)) return false;
    if (featureChoice(switches, id, records) !== "on" || featureLock(id, access, records) !== null) return false;
    const next = new Set(visiting).add(id);
    return on(record.parent, next) && record.requires.every((required) => on(required, next));
  };
  return records.filter(({ id }) => on(id, new Set())).map(({ id }) => id);
}

export function hasFeature(community: { features: readonly string[] }, id: FeatureId): boolean {
  return community.features.includes(id);
}

/** Direct children, in record order. */
export function subFeatures(id: FeatureId): FeatureRecord[];
export function subFeatures<Id extends string>(id: Id, records: readonly FeatureRecordOf<Id>[]): FeatureRecordOf<Id>[];
export function subFeatures(id: string, records: readonly FeatureRecordOf<string>[] = featureRecords): FeatureRecordOf<string>[] {
  return records.filter(({ parent }) => parent === id);
}

// The id is a string so a browser on an older bundle still reads a list that names a newer feature.
export const featureSettingSchema = z.strictObject({ id: z.string(), mode: featureModeSchema, locked: featureLockSchema.optional() });
export const featureSettingsSchema = z.strictObject({ features: z.array(featureSettingSchema) });
export const updateFeatureSchema = z.strictObject({ mode: featureModeSchema, expectedMode: featureModeSchema });

export type FeatureSetting = z.infer<typeof featureSettingSchema>;
export type FeatureSettings = z.infer<typeof featureSettingsSchema>;
export type UpdateFeature = z.infer<typeof updateFeatureSchema>;
