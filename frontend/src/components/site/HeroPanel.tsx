/**
 * The hero's product glimpse: a simulated equity curve inside an accented
 * panel. The figures are illustrative and labelled as such - they are not
 * a real trader's results.
 */
const BARS = [32, 44, 38, 52, 48, 61, 57, 70, 66, 78, 74, 88];

export function HeroPanel() {
  return (
    <div className="relative mx-auto mt-14 max-w-3xl">
      <div className="panel-accent relative p-5 text-left sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-mono text-xs text-accent-b">
            <span className="h-1.5 w-1.5 rounded-full bg-accent-b animate-pulse-dot" aria-hidden="true" />
            SIMULATED ACCOUNT · $100,000
          </div>
          <span className="rounded-full border border-white/10 px-2.5 py-0.5 text-[11px] text-muted-2">Illustrative</span>
        </div>

        <div className="mt-6 grid gap-6 sm:grid-cols-[1fr_auto] sm:items-end">
          <div className="flex h-36 items-end gap-1.5 sm:gap-2" aria-hidden="true">
            {BARS.map((h, i) => (
              <div
                key={i}
                className="flex-1 rounded-t-md bg-brand"
                style={{ height: `${h}%`, opacity: 0.45 + (i / BARS.length) * 0.55 }}
              />
            ))}
          </div>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-1">
            <Figure label="Profit target" value="8%" />
            <Figure label="Daily loss limit" value="3%" />
            <Figure label="Profit split" value="Up to 90%" accent />
          </div>
        </div>
      </div>
    </div>
  );
}

function Figure({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="well px-3.5 py-2.5">
      <p className="text-[11px] text-muted-2">{label}</p>
      <p className={`font-display text-lg font-bold ${accent ? "text-accent-a" : "text-white"}`}>{value}</p>
    </div>
  );
}
