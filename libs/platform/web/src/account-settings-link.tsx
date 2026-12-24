import { Link } from "@tanstack/react-router";
import type { HistoryState } from "@tanstack/react-router";
import { createContext, forwardRef, useContext } from "react";
import type { ComponentPropsWithoutRef } from "react";

declare module "@tanstack/react-router" {
  interface HistoryState {
    accountSettingsOrigin?: string;
    returningToCommunity?: true;
    /**
     * Set by Join or Create, so this visit offers to start the new profile from Your Details.
     * "warned" means the reuse warning was already shown beside the name.
     */
    detailsReview?: "offer" | "warned";
  }
}

export const AccountSettingsOriginContext = createContext<{ key: string; remember: () => void } | undefined>(undefined);

interface AccountSettingsLinkProps extends Pick<ComponentPropsWithoutRef<"a">, "children" | "aria-label" | "className" | "onClick"> {
  to: "/account/notifications" | "/account/usual-times" | "/account/details";
  state?: HistoryState;
}

/** Add the shell's return context to an account settings link opened in a community. */
export const AccountSettingsLink = forwardRef<HTMLAnchorElement, AccountSettingsLinkProps>(function AccountSettingsLink({ state, onClick, ...props }, ref) {
  const origin = useContext(AccountSettingsOriginContext);
  const linkState = origin ? { accountSettingsOrigin: origin.key } : state;
  return <Link {...props} ref={ref} {...(linkState && { state: linkState })} onClick={(event) => {
    onClick?.(event);
    if (!event.defaultPrevented) origin?.remember();
  }} />;
});
