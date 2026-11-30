import { Check, Layers, Zap, Rocket } from "lucide-react";
import { Container } from "@/components/ui/Container";
import { LinkButton } from "@/components/ui/Button";
import { cn } from "@/lib/cn";

const MODELS = [
  {
    key: "one_step",
    icon: Zap,
    name: "One Step",
    tagline: "A single phase for traders who want funding sooner.",
    points: ["10% profit target", "3% daily, 6% overall loss limit", "Minimum 5 trading days", "No consistency rule while you pass"],
  },
  {
    key: "two_step",
    icon: Layers,
    name: "Two Step",
    tagline: "The classic two-phase evaluation with the gentlest targets.",
    points: ["8% then 5% profit targets", "3% daily, 6% overall loss limit", "Minimum 5 trading days per phase", "No consistency rule while you pass"],
    featured: true,
  },
  {
    key: "instant_funding",
    icon: Rocket,
    name: "Instant (Zero)",
    tagline: "Skip the evaluation and start on a funded account.",
    points: ["No evaluation phase", "3% daily, 6% overall loss limit", "Minimum 8 trading days", "10% consistency rule"],
  },
];

export function ChallengeModels() {
  return (
    <section>
      <Container className="py-16">
        <div className="mb-10 text-center">
          <p className="eyebrow">Choose your route</p>
          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">Challenge Models</h2>
        </div>
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          {MODELS.map((m) => (
            <div key={m.key} className={cn("relative flex flex-col p-6", m.featured ? "panel-accent lg:-translate-y-3" : "panel")}>
              {m.featured && (
                <span className="absolute -top-3 right-6 rounded-full bg-brand text-white px-3 py-1 text-[11px] font-semibold uppercase tracking-wide">
                  Most popular
                </span>
              )}
              <div className="flex h-11 w-11 items-center justify-center rounded-[var(--radius)] border border-white/10 bg-[#1e1b4b]">
                <m.icon size={20} className="text-accent-b" aria-hidden="true" />
              </div>
              <h3 className="mt-5 font-display text-xl font-bold text-white">{m.name}</h3>
              <p className="mt-1.5 text-sm text-muted">{m.tagline}</p>
              <ul className="mt-6 flex-1 space-y-3">
                {m.points.map((p) => (
                  <li key={p} className="flex items-start gap-2.5 text-sm text-slate-300">
                    <Check size={16} className="mt-0.5 shrink-0 text-accent-b" aria-hidden="true" />
                    {p}
                  </li>
                ))}
              </ul>
              <LinkButton href={`/pricing?type=${m.key}`} variant={m.featured ? "primary" : "secondary"} className="mt-7 w-full">
                {m.featured ? "Get Challenge" : "View Challenge"}
              </LinkButton>
            </div>
          ))}
        </div>
      </Container>
    </section>
  );
}
