// What the app loads at start from Usual Times: the account page's route and Edit Profile's Available to Call setting.
// Their code downloads when first needed. `#usual-times/web` is the full entry, for other areas' pages.
import { onDemand, onDemandMemberSetting } from "#platform/web";

export { usualTimesPages, usualTimesRoutes } from "./routes";

/** The setting's panel and loader, downloaded only when the profile page loads it, which it does only while the feature is on. */
export const availableToCallPart = onDemand(() => import("./available-to-call").then((module) => module.availableToCallSetting));

/** Available to Call on Edit Profile: loaded and shown only where the owner has the feature on. */
export const availableToCallSetting = onDemandMemberSetting({ id: "available-to-call", feature: "available-to-call", part: availableToCallPart });
