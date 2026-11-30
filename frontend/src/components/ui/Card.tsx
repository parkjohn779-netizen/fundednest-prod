import { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

/**
 * A panel with a ruled header.
 *
 * The header's bottom rule is what gives a column of panels a shared
 * horizon: without it each one sets its own spacing between title and
 * content and the page loses its grid. The title is plain sentence-case
 * text at body weight rather than a styled label — on a plain layout the
 * rule already marks it as a heading.
 */

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("panel p-5", className)} {...rest} />;
}

export function CardHeader({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "-mx-5 -mt-5 mb-5 flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-3.5",
        className,
      )}
      {...rest}
    />
  );
}

export function CardTitle({ className, ...rest }: HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn("font-display text-[15px] font-semibold tracking-tight text-foreground", className)} {...rest} />;
}
