import { Link, useRouterState } from "@tanstack/react-router";
import type { RefCallback } from "react";
import type { Community } from "@folkstead/contracts/community";
import { ChevronIcon } from "@folkstead/ui/controls";
import { usePhone } from "@folkstead/ui/media-query";
import { drawLink, usePageTitleHandoff } from "@folkstead/ui/page-title";
import type { PageBack, PageTitleHandoff, PageTitleStore } from "@folkstead/ui/page-title";
import { setDisplayMode, useDisplayMode } from "#platform/web";
import type { AccountSession } from "#platform/web";
import { BarActions } from "./bar-actions";
import { DebugLinks, useDebugLinks } from "./debug-links";
import { useDisclosure } from "./menu";
import { AccountMenu } from "./routes/account-menu";
import { CommunitySwitcher } from "./routes/community-switcher";

interface BarProps {
  session: AccountSession | undefined;
  current: Community | undefined;
}

/**
 * The sticky top bar. On a phone it is one of three: the place bar (the community and the account) on a community's main pages,
 * the detail bar (the way back and the page's actions) on every page with a parent, and otherwise the brand. Wider screens
 * have one bar, in a slot that keeps its full height, so it can shrink on scroll without moving the page.
 */
export function TopBar({ session, current, titles, barRef }: BarProps & { titles: PageTitleStore; barRef: RefCallback<HTMLElement> }) {
  const handoff = usePageTitleHandoff(titles);
  const back = handoff?.back ?? handoff?.ancestors?.at(-1);
  const bar = !usePhone() ? "wide" : handoff && back ? "detail" : session && current ? "place" : "brand";
  const breadcrumb = bar === "wide" && current !== undefined && Boolean(handoff?.ancestors?.length);
  return (
    <div className="topbar-slot">
      {/* A phone's bar wears the community's palette, like the masthead under it. */}
      <header ref={barRef} className="topbar" data-bar={bar} data-plain={handoff?.plain || undefined} data-breadcrumb={breadcrumb ? "" : undefined}
        data-theme={bar === "wide" ? undefined : current?.theme}>
        {bar === "detail" && handoff && back && <DetailBar handoff={handoff} back={back} signedIn={session !== undefined} />}
        {bar === "place" && session && <>
          <div className="header-brand"><CommunitySwitcher current={current} /></div>
          {handoff?.placeActions && <BarActions actions={handoff.placeActions} />}
          <Account session={session} current={current} />
        </>}
        {(bar === "brand" || bar === "wide") && <>
          <div className="header-brand">
            <Brand />
            {bar === "wide" && session && <CommunitySwitcher current={current} />}
            {breadcrumb && handoff && <Breadcrumb handoff={handoff} />}
          </div>
          {session ? <Account session={session} current={current} /> : <div className="topbar-actions">
            <DebugMenu />
            <DisplayModeControl />
          </div>}
        </>}
      </header>
    </div>
  );
}

function Account({ session, current }: { session: AccountSession; current: Community | undefined }) {
  return <nav className="topbar-actions account-nav" aria-label="Account">
    <AccountMenu key={session.id} email={session.email} accountId={session.id} name={current?.membership.displayName} slug={current?.slug} />
  </nav>;
}

/** The way back, the title once the page's own has scrolled under the bar, and the page's actions. */
function DetailBar({ handoff, back, signedIn }: { handoff: PageTitleHandoff; back: PageBack; signedIn: boolean }) {
  const phoneLabel = "link" in back ? back.phoneLabel : undefined;
  const props = { className: "topbar-back", "aria-label": "Back to " + (phoneLabel ? phoneLabel + ": " : "") + back.label };
  const content = <><ChevronIcon direction="back" /><span>{phoneLabel ?? back.label}</span></>;
  return <>
    <nav className="topbar-way-back" aria-label="Breadcrumb">
      {"link" in back ? drawLink(back.link, props, content)
        : <button type="button" {...props} disabled={back.disabled} onClick={back.onSelect}>{content}</button>}
    </nav>
    {/* The page's own heading stays the one page title; this copy is only a visual handoff, in room that is always kept for it. */}
    <span className="topbar-title" aria-hidden="true">{handoff.hidden && <span>{handoff.title}</span>}</span>
    <div className="topbar-actions">
      {handoff.actions && <BarActions actions={handoff.actions} />}
      {!signedIn && <DisplayModeControl />}
    </div>
  </>;
}

function Brand() {
  return <Link to="/communities" activeOptions={{ exact: true }} className="brand">
    {/* The house from public/icons/folkstead.svg, drawn with theme tokens. */}
    <svg className="brand-mark" aria-hidden="true" viewBox="0 0 80 80" width="28" height="28">
      <rect className="brand-mark-tile" width="80" height="80" rx="20" />
      <path className="brand-mark-roof" d="M18 42 L40 22 L62 42 M24 37 V62 H56 V37" />
      <rect className="brand-mark-glyph" x="35" y="47" width="10" height="15" rx="3" />
      <circle className="brand-mark-glyph" cx="40" cy="36" r="3.5" />
    </svg>
    <span className="brand-name">folkstead</span>
  </Link>;
}

/** Every parent, and the page's title once it has scrolled under the bar. Wider screens only. */
function Breadcrumb({ handoff }: { handoff: PageTitleHandoff }) {
  return <nav className="breadcrumb" aria-label="Breadcrumb">
    <ol>
      {handoff.ancestors?.map(({ label, phoneLabel, link }, index) => <li key={index} data-resource={phoneLabel ? "" : undefined}>
        <ChevronIcon />
        {drawLink(link, { className: "breadcrumb-parent", "aria-label": "Back to " + label }, <span>{label}</span>)}
      </li>)}
      {handoff.hidden && <li className="breadcrumb-current">
        <ChevronIcon />
        <span aria-current="page">{handoff.title}</span>
      </li>}
    </ol>
  </nav>;
}

/** Signed out only. Once signed in, the account menu holds this choice. */
function DisplayModeControl() {
  // The button names the mode it switches to; each choice is saved for this browser.
  const next = useDisplayMode() === "dark" ? "light" : "dark";
  return (
    <button type="button" className="display-mode" aria-label={next === "dark" ? "Switch to dark mode" : "Switch to light mode"}
      onClick={() => setDisplayMode(next)}>
      {next === "dark" ? (
        <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
        </svg>
      ) : (
        <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
        </svg>
      )}
    </button>
  );
}

function DebugMenu() {
  const href = useRouterState({ select: (state) => state.location.href });
  const { open, setOpen, containerRef, triggerRef, onKeyDown, onBlur } = useDisclosure(href);
  const { shown, hasDemo } = useDebugLinks();

  if (!shown) return null;
  return (
    <div className="debug-menu" ref={containerRef} onKeyDown={onKeyDown} onBlur={onBlur}>
      <button
        type="button"
        className="debug-trigger"
        aria-label="Debug"
        aria-expanded={open}
        aria-controls={open ? "debug-menu" : undefined}
        onClick={() => setOpen((current) => !current)}
        ref={triggerRef}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <path d="M9 8.5h6M12 5v2M8 11H4m16 0h-4M8 15H5m14 0h-3M9 18l-2 2m8-2 2 2" />
          <path d="M8 12.5a4 4 0 0 1 8 0v2a4 4 0 0 1-8 0v-2Z" />
          <path d="M12 12v6" />
        </svg>
      </button>
      {open && <div className="menu-popover debug-popover" id="debug-menu">
        <DebugLinks hasDemo={hasDemo} onSelect={() => setOpen(false)} />
      </div>}
    </div>
  );
}
