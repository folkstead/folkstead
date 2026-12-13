import type { MemberBadge } from "@folkstead/contracts/member-badges";
import { Chip } from "@folkstead/ui/controls";

/** The badges a feature contributes beside a member's name. The server composes them as data; nothing here knows a feature. */
export function MemberBadges({ badges }: { badges: readonly MemberBadge[] }) {
  return <>{badges.map((badge) => <Chip key={badge.feature} tone="success">{badge.label}</Chip>)}</>;
}
