import { Slot, Slottable } from "@radix-ui/react-slot";
import { forwardRef, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ComponentProps, ComponentPropsWithoutRef, ReactNode } from "react";
import { PageAncestorsContext, PageReturnContext, PageSampleContext, PageTitleContext, StickyHeightContext, drawLink } from "./page-title";
import type { PageAction, PageAncestor, PageBack, PageTitleHandoff } from "./page-title";
import { usePhone } from "./media-query";
import { Icon } from "./icons";

type ButtonProps = ComponentPropsWithoutRef<"button"> & {
  variant?: "primary" | "secondary" | "quiet" | "danger";
} & (
  | { asChild?: false; pending?: boolean | undefined }
  | { asChild: true; pending?: never }
);

/**
 * A button. While its own action is in flight, set `pending`: the button is disabled and busy, keeps its label and size,
 * and a spinner covers the label once the loading delay has passed. A caller that passes `aria-disabled` keeps the button
 * natively enabled, so keyboard focus stays on it; the caller then guards the click. `pending` is not available with `asChild`.
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { asChild, variant = "primary", className = "", pending, children, ...props }, ref,
) {
  const classes = `button button--${variant} ${className}`;
  if (asChild) return <Slot ref={ref} className={classes} {...props}>{children}</Slot>;
  if (pending === undefined) return <button ref={ref} className={classes} {...props}>{children}</button>;
  return (
    <button ref={ref} className={classes} aria-busy={pending || undefined} data-pending={pending || undefined} {...props} disabled={props.disabled || (pending && props["aria-disabled"] === undefined)}>
      <span className="button-label">{children}</span>
      {pending && <span className="button-spinner" aria-hidden="true"><SpinnerRing /></span>}
    </button>
  );
});

/** The bare ring, for a fixed slot whose control already says it is busy. */
export function SpinnerRing() {
  return (
    <svg className="spinner-ring" aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="100%" height="100%"
      fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
      <circle cx="12" cy="12" r="9" opacity=".25" />
      <path d="M12 3a9 9 0 0 1 9 9" />
    </svg>
  );
}

interface SpinnerProps {
  /** What is loading, for assistive technology, such as "Loading members". Never shown as text. */
  label: string;
  size?: "lg";
  className?: string | undefined;
}

/** A ring for a wait with no predictable shape. It appears after `--loading-delay` and holds still under reduced motion. */
export function Spinner({ label, size, className = "" }: SpinnerProps) {
  return (
    <span className={`spinner ${className}`.trim()} data-size={size} role="status">
      <SpinnerRing />
      <span className="sr-only">{label}</span>
    </span>
  );
}

interface SkeletonProps extends Omit<ComponentProps<"span">, "children" | "role" | "aria-hidden"> {
  width?: string | number | undefined;
  height?: string | number | undefined;
  /**
   * `line` is a block one text line tall, for a stack of lines in a 1.55 line height; `inline` sits in the line of the text
   * around it and takes that line's height; `round` is a circle or pill; `block` takes exactly the size given.
   */
  shape?: "block" | "line" | "inline" | "round";
}

/** A `muted` placeholder block, sized by the caller to match what it stands for. Decorative: pair it with a `SkeletonRegion`. */
export function Skeleton({ width, height, shape = "block", className = "", style, ...props }: SkeletonProps) {
  return <span className={`skeleton ${className}`.trim()} data-shape={shape} aria-hidden="true" style={{ width, height, ...style }} {...props} />;
}

interface SkeletonRegionProps extends Omit<ComponentProps<"div">, "role" | "aria-label"> {
  /** What is loading, for assistive technology, such as "Loading conversations". Never shown as text. */
  label: string;
}

/** A busy region of skeletons. It gives assistive technology one label and hides the placeholders themselves. */
export function SkeletonRegion({ label, children, ...props }: SkeletonRegionProps) {
  return (
    <div role="status" {...props}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

interface SkeletonListProps {
  label: string;
  count: number;
  /** Classes of the real list, such as `item-rows dashboard-rows`, so spacing and dividers match. */
  className?: string | undefined;
  /** Renders one row's contents from the same markup and type classes as the real row, with a `Skeleton` for each text. */
  children: (index: number) => ReactNode;
}

/** A list of placeholder rows. Each row uses the real row's markup, so its height matches the loaded row by construction. */
export function SkeletonList({ label, count, className, children }: SkeletonListProps) {
  return (
    <SkeletonRegion label={label}>
      <ul className={className} aria-hidden="true">
        {Array.from({ length: Math.max(1, count) }, (_, index) => <li key={index}>{children(index)}</li>)}
      </ul>
    </SkeletonRegion>
  );
}

/** A placeholder for `.item-rows` link rows: a title line, and a second `meta` line when `lines` is 2. */
export function SkeletonRows({ label, count, lines = 2, className = "" }: { label: string; count: number; lines?: 1 | 2; className?: string | undefined }) {
  return (
    <SkeletonList label={label} count={count} className={`item-rows ${className}`.trim()}>
      {(index) => (
        <a aria-hidden="true">
          <span className="item-title"><Skeleton shape="inline" width={index % 2 ? "48%" : "62%"} /></span>
          {lines === 2 && <span className="meta"><Skeleton shape="inline" width={index % 2 ? "30%" : "40%"} /></span>}
        </a>
      )}
    </SkeletonList>
  );
}

export function Input({ className = "", ...props }: ComponentProps<"input">) {
  return <input className={`input ${className}`} {...props} />;
}

export function Textarea({ className = "", ...props }: ComponentProps<"textarea">) {
  return <textarea className={`input textarea ${className}`} {...props} />;
}

export function Select({ className = "", ...props }: ComponentProps<"select">) {
  return <select className={`input ${className}`} {...props} />;
}

type FieldProps = {
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
} & (
  | { as?: "input"; controlProps: ComponentPropsWithoutRef<"input"> }
  | { as: "textarea"; controlProps: ComponentPropsWithoutRef<"textarea"> }
  | { as: "select"; controlProps: ComponentPropsWithoutRef<"select"> }
);

export function Field(props: FieldProps) {
  const generatedId = useId();
  const id = props.controlProps.id ?? generatedId;
  const hintId = props.hint ? id + "-hint" : undefined;
  const errorId = props.error ? id + "-error" : undefined;
  const accessibility = {
    id,
    "aria-describedby": [props.controlProps["aria-describedby"], hintId, errorId].filter(Boolean).join(" ") || undefined,
    "aria-invalid": errorId ? true : props.controlProps["aria-invalid"],
  };
  return (
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      {props.as === "textarea" && <Textarea {...props.controlProps} {...accessibility} />}
      {props.as === "select" && <Select {...props.controlProps} {...accessibility} />}
      {(!props.as || props.as === "input") && <Input {...props.controlProps} {...accessibility} />}
      {hintId && <span id={hintId} className="hint">{props.hint}</span>}
      {errorId && <span id={errorId} className="error" role="alert"><ErrorIcon /><span>{props.error}</span></span>}
    </div>
  );
}

function ErrorIcon() {
  return <Icon name="info" size={16} className="error-icon" />;
}

/** Shell-level save confirmation: floats above the page and never intercepts input. */
export function Toast({ children }: Pick<ComponentProps<"p">, "children">) {
  return <p className="toast" role="status">{children}</p>;
}

interface PageHeaderProps {
  eyebrow?: string | undefined;
  title: string;
  /** One line under the title. */
  children?: ReactNode;
  /** The page is a job, such as a form, an account page or an error: the masthead has no tint. */
  plain?: boolean;
  /** The parent page, when the wider bar has no breadcrumbs for it. Phones show it in the bar, wider screens above the title. */
  back?: PageBack | undefined;
  /** The parents, for breadcrumbs on wider screens. The nearest one is the way back on phones, unless `back` is given. */
  ancestors?: readonly PageAncestor[] | undefined;
  /** The page's actions, the main one first. The header or the phone bar draws them. */
  actions?: readonly PageAction[] | undefined;
  /** Icon actions in the place bar, for a page with no way back that hides its masthead, as Chat does. The page draws them itself on wider screens. */
  placeActions?: readonly PageAction[] | undefined;
  /** A display line that stands in for the title on screen, such as a greeting: `<p className="display">`. The title stays for assistive technology and the bar. */
  headline?: ReactNode;
  /** Beside the title, such as a member's photo. */
  lead?: ReactNode;
  /** Above the title, such as a status. */
  status?: ReactNode;
  /** Under the description, such as a date and a place. */
  details?: ReactNode;
}

/** The page title, plus the community eyebrow and the product name, as the browser's document title. */
function documentTitle(title: string, eyebrow: string | undefined) {
  return [title.replace(/\.$/, ""), eyebrow, "Folkstead"].filter(Boolean).join(" \u00b7 ");
}

/**
 * Every routed page renders one PageHeader. It draws the masthead and names the page for the browser and assistive
 * technology. A page with a way back (`back`, or the last of its `ancestors`) gets the detail bar on phones, which then holds
 * the way back and the actions; every other page gets the place bar.
 */
export function PageHeader({ eyebrow, title, children, plain = false, back: ownBack, ancestors: ownAncestors, actions, placeActions, headline, lead, status, details }: PageHeaderProps) {
  const sample = useContext(PageSampleContext);
  const report = useContext(PageTitleContext);
  const inheritedAncestors = useContext(PageAncestorsContext);
  const pageReturn = useContext(PageReturnContext);
  const phone = usePhone();
  const ancestors = ownAncestors ?? inheritedAncestors;
  const back = pageReturn ?? ownBack;
  const cutoff = useContext(StickyHeightContext);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const hidden = useRef(false);
  // The phone bar of a page with a way back draws the link and the actions, so the header leaves them out.
  const inBar = phone && !sample && report !== undefined && (back !== undefined || Boolean(ancestors?.length));
  const handoff = () => {
    const next: PageTitleHandoff = { title, hidden: hidden.current, plain };
    if (back) next.back = back;
    if (ancestors?.length) next.ancestors = ancestors;
    if (actions?.length) next.actions = actions;
    if (placeActions?.length) next.placeActions = placeActions;
    return next;
  };
  const latest = useRef(handoff);
  useEffect(() => {
    if (!sample) document.title = documentTitle(title, eyebrow);
  }, [sample, title, eyebrow]);
  useLayoutEffect(() => {
    if (!sample && report) return () => report(undefined);
  }, [sample, report]);
  useLayoutEffect(() => {
    const heading = titleRef.current;
    if (sample || !report || !heading) return;
    hidden.current = heading.getBoundingClientRect().bottom <= cutoff;
    if (typeof IntersectionObserver === "undefined") return;
    // A title entirely covered by the sticky header and tabs moves into the bar.
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      hidden.current = entry.boundingClientRect.bottom <= cutoff;
      report(latest.current());
    }, { rootMargin: `-${cutoff}px 0px 0px 0px` });
    observer.observe(heading);
    return () => observer.disconnect();
  }, [sample, report, cutoff]);
  // Every render, because the actions close over the page's current state. Only the bar listens.
  useLayoutEffect(() => {
    latest.current = handoff;
    if (!sample) report?.(handoff());
  });
  return (
    <div className="masthead" data-plain={plain || sample || undefined}>
      {back && !sample && !inBar && <PageBackLink back={back} />}
      <div className="page-header">
        <div className="masthead-main">
          {lead}
          <section className="intro">
            {status && <div className="masthead-status">{status}</div>}
            {eyebrow && <p className="eyebrow">{eyebrow}</p>}
            {sample ? <h2>{title}</h2> : <h1 className="display" data-behind-headline={headline ? "" : undefined} tabIndex={-1} ref={titleRef}>{title}</h1>}
            {headline}
            {children && <p className="reading-text">{children}</p>}
            {details}
          </section>
        </div>
        {Boolean(actions?.length) && !inBar && <div className="page-header-actions">
          {actions?.map((action) => <PageActionButton key={action.label} action={action} />)}
        </div>}
      </div>
    </div>
  );
}

/** The way back, above the title: "Back to Meetups". */
function PageBackLink({ back }: { back: PageBack }) {
  const label = "Back to " + back.label;
  return <BackLink>{"link" in back
    ? drawLink(back.link, {}, label)
    : <button type="button" disabled={back.disabled} onClick={back.onSelect}>{label}</button>}</BackLink>;
}

/** One page action as a button with its words. A PageHeader draws its own. */
export function PageActionButton({ action }: { action: PageAction }) {
  const variant = action.variant ?? "secondary";
  if (action.link) return <Button asChild variant={variant}>{drawLink(action.link, {}, action.label)}</Button>;
  const { label, onSelect, pending, disabled, expanded, controlRef } = action;
  return <Button ref={controlRef ?? null} type="button" variant={variant} pending={pending} disabled={disabled} aria-expanded={expanded}
    onClick={onSelect}>{label}</Button>;
}

export function ChevronIcon({ direction = "forward" }: { direction?: "forward" | "back" }) {
  return (
    <svg className="chevron" data-direction={direction} aria-hidden="true" viewBox="0 0 16 16" width="16" height="16"
      fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 3.5 10.5 8 6 12.5" />
    </svg>
  );
}

/** The way back to the parent page. Wraps one link: `<BackLink><Link to="…">Back to Meetups</Link></BackLink>`. */
export function BackLink({ children }: { children: ReactNode }) {
  return <Slot className="back-link"><ChevronIcon direction="back" /><Slottable>{children}</Slottable></Slot>;
}

interface SectionHeadingProps {
  /** The heading element, which keeps its own `id`, `ref`, and `tabIndex`: `<SectionHeading><h2>Next Meetup</h2></SectionHeading>`. */
  children: ReactNode;
  /** How many the section holds. `label` says it in full for assistive technology, such as "3 meetups". */
  count?: { value: number; label: string } | undefined;
  /** One link, at the end of the row. */
  link?: ReactNode;
}

/** A small label over a section. Write it in Title Case; the style capitalizes it, so it never holds text a member wrote. */
export function SectionHeading({ children, count, link }: SectionHeadingProps) {
  return (
    <div className="section-heading">
      {children}
      {count && <span className="section-heading-count"><span aria-hidden="true">{count.value}</span><span className="sr-only">{count.label}</span></span>}
      {link}
    </div>
  );
}

interface EmptyStateProps {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  headingLevel?: 2 | 3;
}

export function EmptyState({ title, children, action, headingLevel = 2 }: EmptyStateProps) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <section className="empty">
      <Heading>{title}</Heading>
      {children && <p className="hint">{children}</p>}
      {action}
    </section>
  );
}

/** Decorative count beside a title. Pair it with text that says what is unread. */
export function UnreadCount({ children }: { children: ReactNode }) {
  return <span className="unread-count" aria-hidden="true">{children}</span>;
}

interface ChipProps extends ComponentProps<"span"> {
  tone?: "accent" | "success" | "danger" | undefined;
}

/** A short status or count. Neutral unless the status needs a tone; always pair color with text. */
export function Chip({ tone, className = "", ...props }: ChipProps) {
  return <span className={`chip ${className}`.trim()} data-tone={tone} {...props} />;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const splitGraphemes = (text: string) => Array.from(graphemes.segment(text), ({ segment }) => segment);

/** The first letters of the first and last words, capitalized, or one for a single word. Emoji and punctuation count only when there is no letter or number. */
function initials(name: string) {
  const letters = name.trim().split(/\s+/u).flatMap((word) => {
    // A keycap emoji is a digit with U+20E3 on top.
    const letter = splitGraphemes(word).find((segment) => /^[\p{L}\p{N}]/u.test(segment) && !segment.includes("\u20E3"));
    if (letter === undefined) return [];
    // Some letters have no single capital: "\u00DF" becomes "SS". Those stay as written.
    const capital = letter.toUpperCase();
    return [splitGraphemes(capital).length === 1 ? capital : letter];
  });
  const [first] = letters;
  if (first === undefined) return splitGraphemes(name.trim())[0] ?? "?";
  return letters.length > 1 ? first + (letters.at(-1) ?? "") : first;
}

/** Decorative photo or initials for a member. The name is always shown beside it. A photo that fails to load shows the initials. */
export function Avatar({ name, size, photo }: { name: string; size?: "lg"; photo?: string | undefined }) {
  const [failed, setFailed] = useState<string>();
  return <span className={size === "lg" ? "avatar avatar--lg" : "avatar"} aria-hidden="true">
    {photo && failed !== photo
      ? <img src={photo} alt="" draggable={false} onError={() => setFailed(photo)} />
      : initials(name)}
  </span>;
}

type NoticeProps = ComponentProps<"div"> & { asChild?: boolean } & (
  /** A word or two that says what happened, such as "Email sent". It comes first, so color never carries the meaning alone. */
  | { label: string; tone?: "info" | "danger" }
  | { label?: never; tone: "danger" }
);

/** An inline error announced when it appears. Renders nothing without a message. */
export function InlineError({ className = "", children, ...props }: Omit<ComponentProps<"p">, "role">) {
  if (children === undefined || children === null || children === false || children === "") return null;
  return <p className={`error ${className}`.trim()} role="alert" {...props}><ErrorIcon /><span>{children}</span></p>;
}

/** An inline message the member should not miss: an open row led by its status `label`, or, without one, a `danger` surface for a confirmation. */
export function Notice({ asChild, tone = "info", label, className = "", children, ...props }: NoticeProps) {
  const Component = asChild ? Slot : "div";
  return (
    <Component className={`notice ${className}`.trim()} data-tone={tone} {...props}>
      {label && <p className="notice-status">{label}</p>}
      <Slottable>{children}</Slottable>
    </Component>
  );
}

interface SegmentedProps<Value extends string> {
  label: string;
  value: Value;
  options: readonly { value: Value; label: string }[];
  onChange: (value: Value) => void;
  disabled?: boolean | undefined;
}

/** A switch between views of the same content. The current choice is pressed, not primary-filled. */
export function Segmented<Value extends string>({ label, value, options, onChange, disabled }: SegmentedProps<Value>) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={option.value === value} disabled={disabled} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** A small stroked glyph on a 16px grid, for compact controls. */
export function GlyphIcon({ path }: { path: string }) {
  return <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
}

/** Move up and Move down buttons for one row of an ordered list, named for the row. */
export function MoveControls({ name, index, count, disabled, onMove }: {
  name: string; index: number; count: number; disabled: boolean; onMove: (offset: -1 | 1) => void;
}) {
  const up = `Move ${name} up`;
  const down = `Move ${name} down`;
  return <div className="move-controls">
    <button type="button" className="icon-button" title={up} aria-label={up}
      disabled={disabled || index === 0} onClick={() => onMove(-1)}><GlyphIcon path="M8 13V3M3.5 7.5 8 3l4.5 4.5" /></button>
    <button type="button" className="icon-button" title={down} aria-label={down}
      disabled={disabled || index === count - 1} onClick={() => onMove(1)}><GlyphIcon path="M8 3v10M3.5 8.5 8 13l4.5-4.5" /></button>
  </div>;
}
