import { LifeBuoy, Activity, BadgeCheck, LineChart } from "lucide-react";
import { Container } from "@/components/ui/Container";
import { LinkButton } from "@/components/ui/Button";

const TILES = [
  { icon: LifeBuoy, title: "Ticketed support", body: "Raise a ticket from your dashboard and follow every reply in one thread." },
  { icon: LineChart, title: "Live rule tracker", body: "See exactly how close you are to every limit, as it changes." },
  { icon: Activity, title: "Public status page", body: "Check market data and platform health before you trade." },
  { icon: BadgeCheck, title: "Verifiable records", body: "Certificates and payouts can be checked by anyone, no login needed." },
];

export function SupportSection() {
  return (
    <section>
      <Container className="py-16">
        <div className="grid gap-10 lg:grid-cols-[1fr_1.2fr] lg:items-center">
          <div>
            <p className="eyebrow">Support &amp; transparency</p>
            <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">Answers when you need them</h2>
            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-muted">
              Everything you need to understand your account is in front of you, and when it isn&apos;t, a person reads your
              ticket.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <LinkButton href="/support">Get Support</LinkButton>
              <LinkButton href="/status" variant="secondary">
                Platform Status
              </LinkButton>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {TILES.map((t) => (
              <div key={t.title} className="panel p-5">
                <t.icon size={20} className="text-accent-b" aria-hidden="true" />
                <h3 className="mt-4 text-sm font-semibold text-white">{t.title}</h3>
                <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{t.body}</p>
              </div>
            ))}
          </div>
        </div>
      </Container>
    </section>
  );
}
