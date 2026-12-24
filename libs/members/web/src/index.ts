// Members on the web: the community's Members directory and a member's profile page. The app loads
// `#members/web/shell` at start; this full entry is for other areas' pages and on-demand modules.
export type { MemberAction } from "./routes";
export { loadAccountDetails, loadAccountPhoto } from "./account-details";
