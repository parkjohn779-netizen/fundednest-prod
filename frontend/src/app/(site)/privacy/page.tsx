import Link from "next/link";
import { LegalPage } from "@/components/site/LegalPage";

export const metadata = {
  title: "Privacy Policy — FundedNest",
  description: "How FundedNest collects, uses, and protects your personal data.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" path="/privacy" updated="August 2026">
      <p>
        We collect the personal and account information you provide during registration and challenge purchase,
        along with technical data such as IP address and device fingerprint used for fraud prevention and account
        security.
      </p>
      <p>
        Trading activity, equity history, and rule evaluations are logged and retained to support the rule engine,
        fraud detection, dispute resolution, and regulatory recordkeeping.
      </p>
      <p>
        We do not sell personal data. Payment information is processed directly by our payment provider, Razorpay,
        and is never stored on FundedNest servers. Payments made before our move to Razorpay were processed by
        Stripe, which we still use to handle refunds on those payments.
      </p>
      <p>
        We use your browser&apos;s local storage to keep you signed in and to remember your selected account and cookie
        choice. If you accept analytics cookies, we use Google Analytics to understand how the site is used and the Meta
        Pixel to measure our advertising. Neither loads if you decline, and you can change your choice by clearing this
        site&apos;s data in your browser. We use Sentry to diagnose errors, with form contents removed.
      </p>
      <p>
        Before your first payout we ask for an identity document and proof of address. They are stored encrypted in
        our database, seen only by the staff who review them (every viewing is logged), and used only to verify who
        you are.
      </p>
      <p>
        To access, correct, or request deletion of your personal data, or for any privacy question, contact{" "}
        <a href="mailto:support@fundednest.in" className="text-accent-a hover:underline">
          support@fundednest.in
        </a>
        . We respond to verified requests within a reasonable period and in line with applicable UAE data
        protection law.
      </p>
      <p>
        This policy covers data handling only. For what a FundedNest account is (a simulated evaluation, not a
        brokerage or investment product) and the risks involved, see our{" "}
        <Link href="/risk-disclosure" className="text-accent-a hover:underline">
          Risk Disclosure
        </Link>
        .
      </p>
    </LegalPage>
  );
}
