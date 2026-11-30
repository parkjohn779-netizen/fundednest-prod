import {
  InputHTMLAttributes,
  LabelHTMLAttributes,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
  forwardRef,
} from "react";
import { cn } from "@/lib/cn";

/**
 * White field, hairline border, no fill tint.
 *
 * The old fields were filled with --surface-2 and sat a step *lighter* than
 * the page, which on a light theme makes a form read as a stack of grey
 * slabs. A white field on the off-white ground reads as somewhere to write,
 * which is the only thing the styling needs to communicate.
 *
 * Heights match Button's, so a filter row of inputs, selects and buttons
 * lines up instead of nearly lining up.
 */

const fieldBase = cn(
  "w-full rounded-[var(--radius)] border border-surface-border-strong bg-[#0b1120]",
  "px-3.5 text-sm text-foreground placeholder:text-muted-2",
  "outline-none transition-[border-color,box-shadow]",
  "hover:border-slate-500",
  "focus:border-accent-b focus:shadow-[0_0_0_3px_rgb(6_182_212/0.2)]",
  "aria-[invalid=true]:border-danger aria-[invalid=true]:shadow-[0_0_0_3px_rgb(244_63_94/0.2)]",
  "disabled:cursor-not-allowed disabled:opacity-60",
);

export function Label({ className, ...rest }: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("mb-1.5 block text-[13px] font-medium text-slate-300", className)} {...rest} />;
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...rest },
  ref,
) {
  return <input ref={ref} className={cn(fieldBase, "h-11", className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, ...rest }, ref) {
    return <textarea ref={ref} className={cn(fieldBase, "min-h-24 py-2.5 leading-relaxed", className)} {...rest} />;
  },
);

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select(
  { className, children, ...rest },
  ref,
) {
  return (
    <select ref={ref} className={cn(fieldBase, "h-11 cursor-pointer", className)} {...rest}>
      {children}
    </select>
  );
});
