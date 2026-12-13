// What the app loads at start from Discussions: its routes, and its Home action, which the app downloads only for a
// community with Discussions on. The pages download when a member first opens Discussions.
import { onDemand } from "#platform/web";

export { discussionRoutes, discussionsPages } from "./routes";

/** Discussions' action on Home. */
export const discussionsHome = onDemand(() => import("./discussions-home").then(({ home }) => home));
