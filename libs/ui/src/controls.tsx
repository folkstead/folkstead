import { Slot, Slottable } from "@radix-ui/react-slot";
import { forwardRef, useEffect, useId } from "react";
import type { ComponentProps, ComponentPropsWithoutRef, ReactNode } from "react";

interface ButtonProps extends ComponentPropsWithoutRef<"button"> {
  asChild?: boolean;
  variant?: "primary" | "secondary" | "quiet" | "danger";
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { asChild, variant = "primary", className = "", ...props }, ref,
) {
  const Component = asChild ? Slot : "button";
  return <Component ref={ref} className={`button button--${variant} ${className}`} {...props} />;
});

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
      {errorId && <span id={errorId} className="error" role="alert">{props.error}</span>}
    </div>
  );
}

export function SaveNotice({ children }: Pick<ComponentProps<"p">, "children">) {
  return <p className="save-notice" role="status">{children}</p>;
}

/** Shell-level save confirmation: floats above the page and never intercepts input. */
export function Toast({ children }: Pick<ComponentProps<"p">, "children">) {
  return <p className="toast" role="status">{children}</p>;
}

interface PageHeaderProps {
  eyebrow?: string | undefined;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}

/** The page title, plus the community eyebrow and the product name, as the browser's document title. */
function documentTitle(title: string, eyebrow: string | undefined) {
  return [title.replace(/\.$/, ""), eyebrow, "Folkstead"].filter(Boolean).join(" \u00b7 ");
}

/** Every routed page renders one PageHeader, which also names the page for the browser and assistive technology. */
export function PageHeader({ eyebrow, title, children, actions }: PageHeaderProps) {
  useEffect(() => {
    document.title = documentTitle(title, eyebrow);
  }, [title, eyebrow]);
  const intro = (
    <section className="intro">
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      <h1 tabIndex={-1}>{title}</h1>
      {children && <p className="reading-text">{children}</p>}
    </section>
  );
  if (!actions) return intro;
  return (
    <div className="page-header">
      {intro}
      <div className="page-header-actions">{actions}</div>
    </div>
  );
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

/** Decorative initial for a member. The name is always shown beside it. */
export function Avatar({ name, size }: { name: string; size?: "lg" }) {
  return <span className={size === "lg" ? "avatar avatar--lg" : "avatar"} aria-hidden="true">{Array.from(name.trim())[0] ?? "?"}</span>;
}

interface NoticeProps extends ComponentProps<"div"> {
  asChild?: boolean;
  tone?: "info" | "danger";
}

/** An inline message about a change or a decision the member should not miss. */
export function Notice({ asChild, tone = "info", className = "", ...props }: NoticeProps) {
  const Component = asChild ? Slot : "div";
  return <Component className={`notice ${className}`.trim()} data-tone={tone} {...props} />;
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
