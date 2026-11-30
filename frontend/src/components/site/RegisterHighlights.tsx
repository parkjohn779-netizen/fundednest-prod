import { BadgeCheck, ShieldCheck, Zap } from "lucide-react";

/** Left side of sign-up: the Two Step rules a new trader is most likely to buy, as published. */
const FIGURES = [
  { label: "Profit target", value: "8% / 5%" },
  { label: "Profit split", value: "Up to 90%", accent: true },
  { label: "Max daily loss", value: "3%" },
  { label: "Max overall loss", value: "6%" },
];

export function RegisterHighlights() {
  return (
    <div className="hidden max-w-xl lg:block">
      <span className="chip font-mono">
        <span className="h-1.5 w-1.5 rounded-full bg-accent-b animate-pulse-dot" aria-hidden="true" />
        Simulated evaluations open
      </span>
      <h2 className="mt-6 font-display text-5xl font-extrabold leading-[1.05] tracking-[-0.035em] text-white">
        Trade up to <span className="text-accent-a">$200,000</span> simulated capital
      </h2>
      <p className="mt-5 text-lg leading-relaxed text-muted">
        Prove your edge in a simulated market. Keep up to 90% of your profit as you scale, with no time limit to pass.
      </p>

      <div className="panel mt-8 p-6">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-2">Two Step highlights</span>
          <span className="flex items-center gap-1.5 font-mono text-sm text-accent-b">
            <BadgeCheck size={15} aria-hidden="true" /> Phase 1 &amp; 2
          </span>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-3">
          {FIGURES.map((f) => (
            <div key={f.label} className="well px-4 py-3.5">
              <dt className="text-xs text-muted-2">{f.label}</dt>
              <dd className={`mt-1 font-mono text-xl font-bold ${f.accent ? "text-accent-b" : "text-white"}`}>{f.value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-4">
        <div className="panel p-5">
          <p className="flex items-center gap-2 font-semibold text-white">
            <Zap size={17} className="text-accent-a" aria-hidden="true" /> Instant credentials
          </p>
          <p className="mt-2 text-sm text-muted">Your account is ready the moment payment clears.</p>
        </div>
        <div className="panel p-5">
          <p className="flex items-center gap-2 font-semibold text-white">
            <ShieldCheck size={17} className="text-accent-a" aria-hidden="true" /> Static drawdown
          </p>
          <p className="mt-2 text-sm text-muted">Never trails your unrealised profit.</p>
        </div>
      </div>
    </div>
  );
}
