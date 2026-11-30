import Link from "next/link";
import { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * Primary is a flat indigo fill: no gradient, glow or inset highlight,
 * matching the solid surfaces everywhere else.
 *
 * Heights are fixed rather than padding-derived, because buttons sit beside
 * inputs and selects constantly and matching heights is the difference
 * between a form looking built and looking assembled.
 *
 * No scale-on-press: a control that shrinks under the cursor reads as a
 * toy, and the colour change already confirms the press.
 */

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

const variantClasses: Record<Variant, string> = {
  primary:
    "bg-brand text-white font-semibold hover:bg-brand-hover active:bg-brand-hover",
  secondary:
    "bg-[#1f2937] text-foreground font-medium border border-white/[0.08] hover:bg-[#273449] hover:border-white/[0.14] active:bg-[#273449]",
  ghost: "text-muted font-medium hover:text-foreground hover:bg-white/[0.04] active:bg-white/[0.06]",
  danger: "bg-danger/10 text-danger font-medium border border-danger/30 hover:bg-danger/15 active:bg-danger/20",
};

const sizeClasses: Record<Size, string> = {
  sm: "h-8 px-3.5 text-[13px]",
  md: "h-10 px-4.5 text-sm",
  lg: "h-12 px-6 text-[15px]",
};

function buttonClasses(variant: Variant, size: Size, className?: string) {
  return cn(
    "inline-flex shrink-0 items-center justify-center gap-2 rounded-[var(--radius)]",
    "whitespace-nowrap transition-all duration-150",
    "disabled:pointer-events-none disabled:opacity-40",
    variantClasses[variant],
    sizeClasses[size],
    className,
  );
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  children: ReactNode;
}

export function Button({ variant = "primary", size = "md", className, children, ...rest }: ButtonProps) {
  return (
    <button className={buttonClasses(variant, size, className)} {...rest}>
      {children}
    </button>
  );
}

interface LinkButtonProps {
  href: string;
  target?: string;
  variant?: Variant;
  size?: Size;
  className?: string;
  children: ReactNode;
  onClick?: () => void;
}

export function LinkButton({
  href,
  target,
  variant = "primary",
  size = "md",
  className,
  children,
  onClick,
}: LinkButtonProps) {
  return (
    <Link href={href} target={target} className={buttonClasses(variant, size, className)} onClick={onClick}>
      {children}
    </Link>
  );
}
