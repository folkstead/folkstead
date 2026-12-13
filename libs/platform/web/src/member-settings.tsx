import type { ComponentType, ReactNode } from "react";
import type { Community } from "@folkstead/contracts/community";
import type { FeatureId } from "@folkstead/contracts/features";

/** A settings panel a feature adds to the member's own profile page. */
export interface MemberSetting {
  id: string;
  /** The feature it belongs to; a setting whose feature is off is neither loaded nor shown. Null for a setting that is always there. */
  feature: FeatureId | null;
  /** Loads the setting's data and returns how to draw its panel with it. */
  load(community: Community, signal: AbortSignal): Promise<(props: { onAccessDenied(): void | Promise<void> }) => ReactNode>;
}

/** Declares a setting from its loader and panel; the data type stays inside. */
export function memberSetting<T>(setting: {
  id: string;
  feature: FeatureId | null;
  load(communityId: string, signal: AbortSignal): Promise<T>;
  Panel: ComponentType<{ community: Community; initial: T; onAccessDenied(): void | Promise<void> }>;
}): MemberSetting {
  const { Panel } = setting;
  return {
    id: setting.id,
    feature: setting.feature,
    async load(community, signal) {
      const data = await setting.load(community.id, signal);
      return (props) => <Panel community={community} initial={data} {...props} />;
    },
  };
}
