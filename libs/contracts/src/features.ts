import { z } from "zod";

export const featureIds = ["members-directory"] as const;
export type FeatureId = (typeof featureIds)[number];
export const featureIdSchema = z.enum(featureIds);
export const featureModeSchema = z.enum(["on", "off"]);
export type FeatureMode = z.infer<typeof featureModeSchema>;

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
  /** Features that must be on for this one to be turned on (enforced by the Features page in a later slice). */
  requires: readonly Id[];
  /** What it adds to shared screens. Slice 3 builds tabs from `tab`; Slices 2 and 3 add Home cards, unread totals, and badges here. */
  contributes: { tab?: { label: string; path: string } };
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
}];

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

type Choices<Id extends string> = Partial<Record<Id, FeatureMode>>;

export function featureChoice(switches: FeatureSwitches, id: FeatureId): FeatureMode;
export function featureChoice<Id extends string>(switches: Choices<Id>, id: Id, records: readonly FeatureRecordOf<Id>[]): FeatureMode;
export function featureChoice(switches: Choices<string>, id: string, records: readonly FeatureRecordOf<string>[] = featureRecords): FeatureMode {
  return switches[id] ?? records.find((record) => record.id === id)?.default ?? "off";
}

/** Features that are on and whose every ancestor is on, in record order. */
export function effectiveFeatures(switches: FeatureSwitches): FeatureId[];
export function effectiveFeatures<Id extends string>(switches: Choices<Id>, records: readonly FeatureRecordOf<Id>[]): Id[];
export function effectiveFeatures(switches: Choices<string>, records: readonly FeatureRecordOf<string>[] = featureRecords): string[] {
  const byId = new Map(records.map((record) => [record.id, record]));
  const on = (id: string | null): boolean => {
    if (id === null) return true;
    const record = byId.get(id);
    return record !== undefined && featureChoice(switches, id, records) === "on" && on(record.parent);
  };
  return records.filter(({ id }) => on(id)).map(({ id }) => id);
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
export const featureSettingSchema = z.strictObject({ id: z.string(), mode: featureModeSchema });
export const featureSettingsSchema = z.strictObject({ features: z.array(featureSettingSchema) });
export const updateFeatureSchema = z.strictObject({ mode: featureModeSchema, expectedMode: featureModeSchema });

export type FeatureSetting = z.infer<typeof featureSettingSchema>;
export type FeatureSettings = z.infer<typeof featureSettingsSchema>;
export type UpdateFeature = z.infer<typeof updateFeatureSchema>;
