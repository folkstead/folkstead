import { Slot } from "@radix-ui/react-slot";
import type { ComponentProps } from "react";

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

export function SaveNotice({ children }: Pick<ComponentProps<"p">, "children">) {
  return <p className="save-notice" role="status">{children}</p>;
}
