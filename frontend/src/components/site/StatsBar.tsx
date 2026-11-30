import { Container } from "@/components/ui/Container";

/** Published facts only: every figure here is a rule or a product limit, not a claim about results. */
const FIGURES = [
  { value: "$200K", label: "Largest starting account" },
  { value: "80–90%", label: "Profit split, rising as you scale" },
  { value: "31", label: "Instruments: FX, metals, crypto" },
];

export function StatsBar() {
  return (
    <section>
      <Container className="pb-8">
        <div className="panel mx-auto grid max-w-4xl grid-cols-1 divide-y divide-white/[0.06] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {FIGURES.map((f) => (
            <div key={f.label} className="px-6 py-6 text-center">
              <p className="tabular font-display text-3xl font-extrabold tracking-tight text-white">{f.value}</p>
              <p className="mt-1.5 text-xs uppercase tracking-[0.1em] text-muted-2">{f.label}</p>
            </div>
          ))}
        </div>
      </Container>
    </section>
  );
}
