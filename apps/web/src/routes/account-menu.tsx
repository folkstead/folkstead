import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { staffSessionSchema } from "@folkstead/contracts/chat-reports";
import { accountSetupSchema } from "@folkstead/contracts/setup";
import { legalPages } from "@folkstead/contracts/legal";
import { api, setDisplayMode, useDisplayMode, useSignOut } from "#platform/web";
import { useChangelogDialog } from "../changelog";
import { DebugLinks, useDebugLinks } from "../debug-links";
import { useDisclosure } from "../menu";
import { accountSetupPath } from "../setup/setup-state";
import { DeleteAccount } from "./delete-account";
import { Avatar, InlineError, Segmented } from "@folkstead/ui/controls";

const displayModeOptions = [{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }] as const;

/** Who is signed in, and the account actions that do not belong in the page header. Communities live in the switcher. */
export function AccountMenu({ email, accountId, name }: {
  email: string | null;
  accountId: string;
  /** The member's name in the community that is open, for the initials. Elsewhere the button shows a person. */
  name?: string | undefined;
}) {
  const displayMode = useDisplayMode();
  const href = useRouterState({ select: (state) => state.location.href });
  const { open, setOpen, containerRef, triggerRef, onKeyDown, onBlur } = useDisclosure(href);
  const { pending, error, signOut } = useSignOut();
  const [deleting, setDeleting] = useState(false);
  // The dialog belongs to this component, not the popover, so it outlives the menu that opened it. It sits in the
  // document body, outside the header navigation.
  const changelog = useChangelogDialog("account-changelog-title", () => triggerRef.current?.focus());
  const debug = useDebugLinks();
  const version = import.meta.env.VITE_FOLKSTEAD_APP_VERSION;
  // Staff are known to the server only; ask when the menu opens, and show the item to nobody else.
  const [staff, setStaff] = useState<{ accountId: string; staff: boolean }>();
  // Setup is offered only while it is unfinished; asked when the menu opens, like staff.
  const [setup, setSetup] = useState<{ accountId: string; open: boolean }>();
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void api("/api/staff/session", staffSessionSchema, { signal: controller.signal, cache: "no-store" })
      .then((session) => setStaff({ accountId, staff: session.staff })).catch(() => undefined);
    void api(accountSetupPath, accountSetupSchema, { signal: controller.signal, cache: "no-store" })
      .then(({ complete }) => setSetup({ accountId, open: !complete })).catch(() => undefined);
    return () => controller.abort();
  }, [open, accountId]);
  const isStaff = staff?.accountId === accountId && staff.staff;
  return (
    <>
      <div className="account-menu" ref={containerRef} onKeyDown={onKeyDown} onBlur={onBlur}>
        <button
          type="button"
          className="account-trigger"
          aria-label="Account menu"
          aria-expanded={open}
          aria-controls={open ? "account-menu" : undefined}
          onClick={() => setOpen((current) => !current)}
          ref={triggerRef}
        >
          {name !== undefined ? <Avatar name={name} /> : <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="8.5" r="3.5" />
            <path d="M5 20c.6-3.6 3.4-5.5 7-5.5s6.4 1.9 7 5.5" />
          </svg>}
        </button>
        {open && <div className="menu-popover" id="account-menu">
          <p className="account-identity"><span className="meta">{email === null ? "Signed in" : "Signed in as"}</span>{email !== null && <span>{email}</span>}</p>
          {setup?.accountId === accountId && setup.open && <Link to="/account/setup">Account Setup</Link>}
          <Link to="/account/usual-times">Usual Times</Link>
          <Link to="/account/notifications">Notifications</Link>
          <Link to="/account/sign-in">Sign-in Methods</Link>
          <Link to="/help">Help</Link>
          {Object.values(legalPages).map(({ path, title }) => <Link key={path} to={path}>{title}</Link>)}
          {isStaff && <Link to="/staff/reports">Staff Reports</Link>}
          {isStaff && <Link to="/staff/communities">Staff Communities</Link>}
          <div className="account-display-mode">
            <Segmented label="Display mode" value={displayMode} options={displayModeOptions} onChange={setDisplayMode} />
          </div>
          {debug.shown && <>
            <hr />
            <DebugLinks hasDemo={debug.hasDemo} onSelect={() => setOpen(false)} />
          </>}
          {(isStaff || debug.shown) && <hr />}
          <button type="button" aria-haspopup="dialog" onClick={() => {
            setOpen(false);
            setDeleting(true);
          }}>Delete my account</button>
          <button type="button" disabled={pending} onClick={signOut}>Sign out</button>
          <InlineError>{error}</InlineError>
          <button type="button" className="account-version" aria-label={`Open changelog, version ${version}`} aria-haspopup="dialog"
            onClick={() => {
              setOpen(false);
              changelog.open();
            }}>Folkstead v{version}</button>
        </div>}
      </div>
      {createPortal(changelog.element, document.body)}
      {deleting && createPortal(<DeleteAccount key={accountId} onClose={() => {
        setDeleting(false);
        requestAnimationFrame(() => triggerRef.current?.focus());
      }} />, document.body)}
    </>
  );
}
