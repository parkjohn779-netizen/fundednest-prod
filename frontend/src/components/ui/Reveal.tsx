"use client";

import { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useScrollReveal } from "@/lib/useScrollReveal";

/** Wraps a single grid item so it fades/slides in on scroll, staggered via `delay`. */
export function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  const { ref, style } = useScrollReveal<HTMLDivElement>(delay);
  return (
    <div ref={ref} style={style} className={cn("reveal", className)}>
      {children}
    </div>
  );
}
