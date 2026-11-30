import { TrendingUp, Check } from "lucide-react";
import { Container } from "@/components/ui/Container";
import { LinkButton } from "@/components/ui/Button";

/** The scaling plan as enforced in the rule engine: +25% size and +5 points of split per clean month, four times. */
const LEVELS = [
  { level: "Start", size: "$100K", split: "80%" },
  { level: "Level 1", size: "$125K", split: "85%" },
  { level: "Level 2", size: "$156K", split: "90%" },
  { level: "Level 4", size: "$244K", split: "90%" },
];

export function ScalingSpotlight() {
  return (
    <section>
      <Container className="py-16">
        <div className="panel overflow-hidden">
          <div className="grid gap-10 p-7 sm:p-10 lg:grid-cols-[1.1fr_1fr] lg:items-center">
            <div>
              <p className="eyebrow">Scaling plan</p>
              <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">Grow the account you earned</h2>
              <p className="mt-4 max-w-lg text-[15px] leading-relaxed text-muted">
                Every calendar month you grow a funded account by 10% without a rule violation, it grows by another 25% and
                your profit split rises by 5 points, up to 90%. Four levels, no extra fee.
              </p>
              <ul className="mt-6 space-y-2.5 text-sm text-slate-300">
                {["+25% account size per clean month", "+5 points of profit split, up to 90%", "Up to four scaling levels"].map((p) => (
                  <li key={p} className="flex items-center gap-2.5">
                    <Check size={16} className="text-accent-b" aria-hidden="true" />
                    {p}
                  </li>
                ))}
              </ul>
              <LinkButton href="/challenges" className="mt-8">
                See the full rules
              </LinkButton>
            </div>

            <div className="panel-accent p-6">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-accent-b">EXAMPLE · $100K ACCOUNT</span>
                <TrendingUp size={18} className="text-accent-b" aria-hidden="true" />
              </div>
              <div className="mt-5 space-y-2.5">
                {LEVELS.map((l) => (
                  <div key={l.level} className="well flex items-center justify-between px-4 py-3">
                    <span className="text-sm text-muted">{l.level}</span>
                    <span className="tabular font-display text-base font-bold text-white">{l.size}</span>
                    <span className="tabular rounded-full bg-accent-b/10 px-2.5 py-0.5 text-xs font-semibold text-accent-b">{l.split}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}
