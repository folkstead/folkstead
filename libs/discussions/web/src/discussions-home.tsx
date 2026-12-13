import { plainCards } from "#platform/web";
import type { AreaHome } from "#platform/web";
import { DiscussionsLink } from "./home-link";

/** Discussions' action on Home, "Go to Discussions", which needs no data. Downloaded only while Discussions is on. */
export const home: AreaHome = plainCards({ "discussions-link": DiscussionsLink });
