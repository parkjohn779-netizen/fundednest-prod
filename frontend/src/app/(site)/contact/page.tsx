import Link from "next/link";
import { Container, SectionHeading } from "@/components/ui/Container";
import { ContactForm } from "@/components/site/ContactForm";
import { Card } from "@/components/ui/Card";
import { JsonLd } from "@/components/site/JsonLd";
import { breadcrumbJsonLd } from "@/lib/breadcrumbJsonLd";
import { FAQ_ITEMS } from "@/lib/faqData";
import { Mail, MessageCircle, Clock, ArrowRight } from "lucide-react";

export const metadata = {
  title: "Contact — FundedNest",
  description: "Get in touch with the FundedNest team about your account, a challenge, or a payout.",
  alternates: { canonical: "/contact" },
};

const BREADCRUMB_JSON_LD = breadcrumbJsonLd([{ name: "Contact", path: "/contact" }]);

const INFO_ITEMS = [
  { icon: Mail, label: "Direct Inquiry", value: "support@fundednest.in", href: "mailto:support@fundednest.in" },
  { icon: MessageCircle, label: "Dashboard Support", value: "Available from your trader dashboard", href: "/login" },
  { icon: Clock, label: "Response Time", value: "Within 24 hours, 7 days a week" },
];

// Real FAQ content, not filler - matched to the three questions a prospect
// or existing trader most often has (payouts, platform, resets).
const QUICK_HELP_QUESTIONS = ["How fast are payouts processed?", "What platform do I trade on?", "What happens if I breach a rule?"];
const QUICK_HELP = QUICK_HELP_QUESTIONS.map((q) => FAQ_ITEMS.find((item) => item.question === q)).filter((item): item is (typeof FAQ_ITEMS)[number] => !!item);

export default function ContactPage() {
  return (
    <div className="py-20">
      <JsonLd data={BREADCRUMB_JSON_LD} />
      <Container className="grid grid-cols-1 gap-12 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <SectionHeading level="h1" eyebrow="Get In Touch" title="Contact Support" subtitle="Questions about your account, a challenge, or a payout? Our team is here to help." center={false} />
          <div className="space-y-4">
            {INFO_ITEMS.map(({ icon: Icon, label, value, href }) => {
              const content = (
                <Card className="flex items-center gap-4 transition-colors hover:border-accent-a/40">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius)] bg-accent-a/10 text-accent-a">
                    <Icon size={19} />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-foreground">{label}</p>
                    <p className="text-sm text-muted">{value}</p>
                  </div>
                </Card>
              );
              return href ? (
                <Link key={label} href={href} className="block">
                  {content}
                </Link>
              ) : (
                <div key={label}>{content}</div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-3">
          <ContactForm />
        </div>
      </Container>

      <Container className="mt-20">
        <div className="mb-6 flex items-end justify-between">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-accent-a">Self-Service Knowledge Base</p>
            <h2 className="text-2xl font-bold text-foreground">Quick Help</h2>
          </div>
          <Link href="/faq" className="flex shrink-0 items-center gap-1 text-sm font-medium text-accent-a hover:underline">
            Browse Full FAQ <ArrowRight size={14} />
          </Link>
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          {QUICK_HELP.map((item) => (
            <Link key={item.question} href="/faq" className="block">
              <Card className="h-full border-l-2 border-l-accent-a transition-colors hover:border-surface-border-strong">
                <p className="text-sm font-semibold text-foreground">{item.question}</p>
                <p className="mt-2 line-clamp-3 text-sm text-muted">{item.answer}</p>
              </Card>
            </Link>
          ))}
        </div>
      </Container>
    </div>
  );
}
