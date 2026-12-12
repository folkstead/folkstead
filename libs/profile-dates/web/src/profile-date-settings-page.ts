import { lazyRouteComponent } from "@tanstack/react-router";

/** The owner's profile fields page, loaded only when Community Admin opens it. */
export const ProfileDateSettingsPage = lazyRouteComponent(() => import("./profile-date-settings"), "ProfileDateSettingsPage");
