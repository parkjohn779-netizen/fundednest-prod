import { BadgeCheck, Clock, Activity, TrendingDown } from "lucide-react";
import { Container } from "@/components/ui/Container";

const FEATURES = [
  { icon: TrendingDown, title: "Static drawdown", body: "Your loss floor is fixed at your starting balance and never trails up." },
  { icon: Clock, title: "No time limit", body: "Take as long as you need to reach the target. No deadline to beat." },
  { icon: BadgeCheck, title: "Checkable certificates", body: "Every certificate resolves against our public register." },
  { icon: Activity, title: "Public status page", body: "Live market data and platform health, open to anyone." },
];

export function FeatureGrid() {
  return (
    <section>
      <Container className="py-16">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">Rules you can read before you pay</h2>
            <p className="mt-2 max-w-xl text-[15px] text-muted">Every limit is published, enforced the same way for everyone, and visible live in your dashboard.</p>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f) => (
            <div key={f.title} className="panel flex gap-4 p-5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius)] border border-white/10 bg-[#1e1b4b]">
                <f.icon size={18} className="text-accent-b" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-white">{f.title}</h3>
                <p className="mt-1 text-[13px] leading-relaxed text-muted">{f.body}</p>
              </div>
            </div>
          ))}
        </div>
      </Container>
    </section>
  );
}
