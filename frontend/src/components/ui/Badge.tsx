import { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * A dot and a word, not a coloured pill.
 *
 * Status appears mostly in dense tables, where a tinted rounded capsule on
 * every row competes with the data it is annotating — the colour ends up
 * louder than the number beside it. A small dot carries the same coding at
 * a fraction of the weight, and the label still says the status in words,
 * so the meaning does not depend on colour alone.
 */

type Tone = "neutral" | "success" | "warning" | "danger" | "accent";

const dotClasses: Record<Tone, string> = {
  neutral: "bg-muted-2",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  accent: "bg-accent-a",
};

export function Badge({
  tone = "neutral",
  children,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] capitalize text-foreground",
        className,
      )}
    >
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dotClasses[tone])} aria-hidden="true" />
      {children}
    </span>
  );
}

export function statusTone(status: string): Tone {
  switch (status) {
    case "active":
    case "passed":
    case "funded":
    case "approved":
    case "paid":
    case "succeeded":
      return "success";
    case "pending":
    case "requested":
    case "under_review":
    case "processing":
      return "warning";
    case "breached":
    case "suspended":
    case "frozen":
    case "rejected":
    case "failed":
    case "closed":
      return "danger";
    default:
      return "neutral";
  }
}
