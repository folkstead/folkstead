import type { ComponentType, ReactNode } from "react";
import type { Community } from "@folkstead/contracts/community";
import type { FeatureId } from "@folkstead/contracts/features";
import type { OnDemand } from "./on-demand";

/** A settings panel a feature adds to the member's own profile page. */
export interface MemberSetting {
  id: string;
  /** The feature it belongs to; a setting whose feature is off is neither loaded nor shown. Null for a setting that is always there. */
  feature: FeatureId | null;
  /** Loads the setting's data and returns how to draw its panel with it. */
  load(community: Community, signal: AbortSignal): Promise<(props: { onAccessDenied(): void | Promise<void> }) => ReactNode>;
}

/** What a setting's downloaded file provides: how to load its data and the panel that shows it. */
export interface MemberSettingPart<T> {
  load(communityId: string, signal: AbortSignal): Promise<T>;
  Panel: ComponentType<{ community: Community; initial: T; onAccessDenied(): void | Promise<void> }>;
}

/**
 * Declares a setting whose code downloads only when the profile page loads it. The page skips a setting whose feature
 * is off before calling `load`, so an off feature downloads nothing. The data type stays inside.
 */
export function onDemandMemberSetting<T>({ id, feature, part }: { id: string; feature: FeatureId | null; part: OnDemand<MemberSettingPart<T>> }): MemberSetting {
  return {
    id,
    feature,
    async load(community, signal) {
      const setting = await part.load();
      const { Panel } = setting;
      const data = await setting.load(community.id, signal);
      return (props) => <Panel community={community} initial={data} {...props} />;
    },
  };
}
