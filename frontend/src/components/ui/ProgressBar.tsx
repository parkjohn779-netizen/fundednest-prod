import { cn } from "@/lib/cn";

export function ProgressBar({ percent, tone = "accent" }: { percent: number; tone?: "accent" | "danger" | "warning" }) {
  const clamped = Math.min(100, Math.max(0, percent));
  const barColor = tone === "danger" ? "bg-danger" : tone === "warning" ? "bg-warning" : "bg-brand";

  return (
    <div className="h-1.5 w-full overflow-hidden rounded-[2px] bg-surface-3">
      <div className={cn("h-full rounded-[2px] transition-all", barColor)} style={{ width: `${clamped}%` }} />
    </div>
  );
}
