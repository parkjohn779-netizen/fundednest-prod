import { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** The accented card every sign-in screen sits in: an icon tile, an optional heading, then the form. */
export function AuthCard({
  icon,
  title,
  subtitle,
  children,
  className,
}: {
  icon: ReactNode;
  title?: string;
  subtitle?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("panel-accent w-full max-w-[460px] p-7 sm:p-10", className)}>
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-[#1f2937] text-accent-b">
        {icon}
      </div>
      {title && <h1 className="mt-6 text-center font-display text-[28px] font-bold leading-tight tracking-tight text-white">{title}</h1>}
      {subtitle && <p className="mx-auto mt-3 max-w-sm text-center text-[15px] leading-relaxed text-muted">{subtitle}</p>}
      <div className={cn(title ? "mt-8" : "mt-6")}>{children}</div>
    </div>
  );
}

/** The two quiet reassurance lines under a sign-in card. */
export function AuthFootnotes() {
  return (
    <div className="mt-8 flex flex-wrap items-center justify-center gap-x-8 gap-y-2 font-mono text-xs text-muted-2">
      <span className="flex items-center gap-2">
        <span className="h-1.5 w-1.5 rounded-full bg-accent-b" aria-hidden="true" />
        Simulated evaluation environment
      </span>
      <span className="flex items-center gap-2">
        <span className="h-1.5 w-1.5 rounded-full bg-brand" aria-hidden="true" />
        Encrypted sessions · 2FA available
      </span>
    </div>
  );
}
