// What the app loads at start from Profile Dates: the Profile route, and Home's required-profile card as a part to
// download. The Profile page downloads when a member first opens it; `#profile-dates/web` is the full entry, for other
// areas' pages and on-demand modules.
import { onDemand } from "#platform/web";

export { profilePages, profileRoutes } from "./routes";

/** Home's card that asks for missing required profile fields. Core to every community; its code (with phone number checks) downloads when Home is on its way. */
export const requiredProfileCard = onDemand(() => import("./required-profile").then((module) => module.RequiredProfileCard));
