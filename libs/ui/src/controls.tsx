import { Slot } from "@radix-ui/react-slot";
import { useId } from "react";
import type { ComponentProps, ComponentPropsWithoutRef } from "react";

interface ButtonProps extends ComponentProps<"button"> {
  asChild?: boolean;
  variant?: "primary" | "secondary";
}

export function Button({ asChild, variant = "primary", className = "", ...props }: ButtonProps) {
  const Component = asChild ? Slot : "button";
  return <Component className={`button button--${variant} ${className}`} {...props} />;
}

export function Input({ className = "", ...props }: ComponentProps<"input">) {
  return <input className={`input ${className}`} {...props} />;
}

export function Textarea({ className = "", ...props }: ComponentProps<"textarea">) {
  return <textarea className={`input textarea ${className}`} {...props} />;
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
    <div style={{ display: "grid", gap: 6 }}>
      <label htmlFor={id}>{props.label}</label>
      {props.as === "textarea" && <Textarea {...props.controlProps} {...accessibility} />}
      {props.as === "select" && <select {...props.controlProps} {...accessibility} className={`input ${props.controlProps.className ?? ""}`} />}
      {(!props.as || props.as === "input") && <Input {...props.controlProps} {...accessibility} />}
      {hintId && <span id={hintId} className="hint">{props.hint}</span>}
      {errorId && <span id={errorId} className="error" role="alert">{props.error}</span>}
    </div>
  );
}

export function SaveNotice({ children }: Pick<ComponentProps<"p">, "children">) {
  return <p className="save-notice" role="status">{children}</p>;
}
