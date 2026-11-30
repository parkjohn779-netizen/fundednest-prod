import { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

/**
 * Page width and section headings.
 *
 * Two changes beyond styling:
 *
 * No longer a client component. It used `useScrollReveal`, which made every
 * page that renders a heading a client boundary — for an animation that has
 * been removed. Dropping the hook lets these render on the server.
 *
 * Headings are left-aligned by default. Centred headings over left-aligned
 * body content leave the reader's eye hunting for where each block starts;
 * on a plain layout the left edge is the structure. `center` is kept for
 * the few places that genuinely want it.
 */

export function Container({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("mx-auto w-full max-w-7xl px-5 sm:px-6 lg:px-8", className)} {...rest} />;
}

export function SectionHeading({
  eyebrow,
  title,
  subtitle,
  center = false,
  level = "h2",
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  center?: boolean;
  /**
   * Every page needs exactly one real `h1`. This used to render `h2`
   * regardless, so any page using it for its main title shipped with no
   * `h1` at all. Pass "h1" on a page title; leave the default below it.
   */
  level?: "h1" | "h2";
}) {
  const Heading = level;
  return (
    <div className={cn("mb-10 max-w-2xl", center && "mx-auto text-center")}>
      {eyebrow && <p className="eyebrow mb-3">{eyebrow}</p>}
      <Heading
        className={cn(
          "font-display font-bold tracking-[-0.03em] text-white",
          level === "h1" ? "text-4xl sm:text-5xl" : "text-3xl sm:text-4xl",
        )}
      >
        {title}
      </Heading>
      {subtitle && <p className="mt-4 text-base leading-relaxed text-muted">{subtitle}</p>}
    </div>
  );
}
