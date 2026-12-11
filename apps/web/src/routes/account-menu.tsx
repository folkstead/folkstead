import { Link, useRouterState } from "@tanstack/react-router";
import { useDisclosure } from "../menu";
import { useSignOut } from "./auth";

/** Who is signed in, and the platform destinations that do not belong in the page header. */
export function AccountMenu({ email }: { email: string }) {
  const href = useRouterState({ select: (state) => state.location.href });
  const { open, setOpen, containerRef, triggerRef, onKeyDown, onBlur } = useDisclosure(href);
  const { pending, error, signOut } = useSignOut();
  const close = () => setOpen(false);
  const version = import.meta.env.VITE_FOLKSTEAD_APP_VERSION;
  return (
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
        <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="8.5" r="3.5" />
          <path d="M5 20c.6-3.6 3.4-5.5 7-5.5s6.4 1.9 7 5.5" />
        </svg>
      </button>
      {open && <div className="menu-popover" id="account-menu">
        <p className="account-identity"><span className="meta">Signed in as</span><span>{email}</span></p>
        <Link to="/communities" className="account-menu-communities" activeOptions={{ exact: true }} onClick={close}>Your Communities</Link>
        <Link to="/communities/dashboard" onClick={close}>Communities Dashboard</Link>
        <hr />
        <button type="button" disabled={pending} onClick={signOut}>Sign out</button>
        {error && <p className="error" role="alert">{error}</p>}
        <Link to="/changelog" className="account-version" aria-label={`Changelog, version ${version}`} onClick={close}>Folkstead v{version}</Link>
      </div>}
    </div>
  );
}
