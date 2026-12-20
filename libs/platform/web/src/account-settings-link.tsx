import { Link } from "@tanstack/react-router";
import { createContext, forwardRef, useContext } from "react";
import type { ComponentProps } from "react";

declare module "@tanstack/react-router" {
  interface HistoryState {
    accountSettingsOrigin?: string;
    returningToCommunity?: true;
  }
}

export const AccountSettingsOriginContext = createContext<{ key: string; remember: () => void } | undefined>(undefined);

/** Add the shell's return context to an account settings link opened in a community. */
export const AccountSettingsLink = forwardRef<HTMLAnchorElement, Pick<ComponentProps<typeof Link>, "children" | "aria-label" | "className" | "state" | "onClick"> & {
  to: "/account/notifications" | "/account/usual-times";
}>(function AccountSettingsLink({ state, onClick, ...props }, ref) {
  const origin = useContext(AccountSettingsOriginContext);
  const linkState = origin ? { accountSettingsOrigin: origin.key } : state;
  return <Link {...props} ref={ref} {...(linkState && { state: linkState })} onClick={(event) => {
    onClick?.(event);
    if (!event.defaultPrevented) origin?.remember();
  }} />;
});
