import { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * A figure with its name underneath.
 *
 * Label below the value, not above: a dashboard is scanned for magnitudes
 * first, and only once a number is interesting does its name matter. The
 * old tile led with an uppercase label and boxed its icon in a tinted
 * rounded square, which put three competing elements in a small box.
 *
 * The icon is gone entirely. In a row of four tiles the icons were the
 * only colour on screen and carried no information the label did not
 * already give. The prop is kept so call sites do not need editing.
 */

interface StatTileProps {
  label: string;
  value: ReactNode;
  delta?: string;
  deltaTone?: "up" | "down" | "neutral";
  /** Accepted and ignored — see above. */
  icon?: ReactNode;
  className?: string;
}

export function StatTile({ label, value, delta, deltaTone = "neutral", className }: StatTileProps) {
  return (
    <div className={cn("panel p-5", className)}>
      <div className="tabular font-display text-2xl font-bold leading-none tracking-tight text-foreground">{value}</div>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-[13px] text-muted">{label}</span>
        {delta && (
          <span
            className={cn(
              "tabular text-[13px] font-medium",
              deltaTone === "up" && "text-success",
              deltaTone === "down" && "text-danger",
              deltaTone === "neutral" && "text-muted-2",
            )}
          >
            {delta}
          </span>
        )}
      </div>
    </div>
  );
}
