import Link from "next/link";
import { LegalPage } from "@/components/site/LegalPage";

export const metadata = {
  title: "Terms of Service — FundedNest",
  description: "The terms governing your use of the FundedNest platform and funded accounts.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service" path="/terms" updated="August 2026">
      <p>
        In these Terms, &quot;FundedNest&quot;, &quot;we&quot;, &quot;us&quot; and &quot;our&quot; refer to the operator of the FundedNest platform.
      </p>

      <h2 className="text-base font-semibold text-foreground">The Service</h2>
      <p>
        These Terms of Service govern your use of FundedNest&apos;s evaluation and funded trading programs. By
        purchasing a challenge or using the platform, you agree to trade within the rule set assigned to your
        account, including daily loss, total loss, minimum trading days, and news/weekend trading restrictions.
      </p>
      <p>
        Every account on the platform — evaluation and funded-stage alike — operates in a simulated trading
        environment using real-time market pricing; no order is routed to a live broker, exchange, or liquidity
        provider. A &quot;funded&quot; account is a simulated funded-stage account: the payouts you can earn on it
        are real and are paid by FundedNest from its own funds under the profit-split arrangement disclosed on
        your account&apos;s plan, but the trading itself remains simulated. FundedNest is a
        technology platform; it is not a bank, broker-dealer, investment firm, or regulated financial-services
        provider, and it does not hold client money as deposits or investments.
      </p>

      <h2 className="text-base font-semibold text-foreground">Eligibility</h2>
      <p>
        You must be at least 18 years old and legally able to enter into contracts to use the platform. You are
        responsible for ensuring that your use of the platform is lawful in the jurisdiction you access it from.
        One person may not operate multiple accounts to circumvent risk limits.
      </p>

      <h2 className="text-base font-semibold text-foreground">Fees — All Sales Final</h2>
      <p>
        Challenge fees and add-on purchases are service fees for access to a simulated evaluation, not deposits or
        investments. <strong>All fees are final and non-refundable</strong>, as set out in our{" "}
        <Link href="/refund-policy" className="text-accent-a hover:underline">
          No-Refund Policy
        </Link>
        . Initiating a chargeback on a fee that was correctly charged is a breach of these Terms and results in
        immediate account suspension.
      </p>

      <h2 className="text-base font-semibold text-foreground">Account Conduct &amp; Termination</h2>
      <p>
        FundedNest reserves the right to suspend or terminate accounts found in violation of the rule book, including
        but not limited to arbitrage, latency abuse, tick manipulation, and the use of multiple accounts to
        circumvent risk limits. Payouts under the profit-split program are conditional on full compliance with the
        rule set and these Terms at the time of the payout request.
      </p>
      <p>
        Each account is governed by the specific rule set assigned to it at purchase, shown in your dashboard&apos;s
        rule tracker. For accounts purchased from August 2026 onward this includes a minimum position holding period
        (currently 120 seconds) before a manual close — stop loss, take profit, and risk liquidations remain active
        at all times and are unaffected by it. Rule sets are never retroactively tightened on existing accounts.
      </p>

      <h2 className="text-base font-semibold text-foreground">No Investment Advice</h2>
      <p>
        No order placed on a FundedNest account is routed to a live exchange, broker, or liquidity provider, and
        nothing in these Terms, on this website, or in any FundedNest communication constitutes investment
        advice or a solicitation to buy, sell, or trade any financial instrument. FundedNest does not act as a
        broker, custodian, or financial intermediary. See our{" "}
        <Link href="/risk-disclosure" className="text-accent-a hover:underline">
          Risk Disclosure
        </Link>{" "}
        for the full disclosure governing every account.
      </p>

      <h2 className="text-base font-semibold text-foreground">Limitation of Liability</h2>
      <p>
        To the maximum extent permitted by applicable law, FundedNest&apos;s total aggregate
        liability arising out of or relating to the platform is limited to the fees you paid to us in the twelve
        months preceding the event giving rise to the claim. We are not liable for indirect, incidental, or
        consequential losses, or for losses caused by market data interruptions, third-party payment providers, or
        events outside our reasonable control.
      </p>

      <h2 className="text-base font-semibold text-foreground">Changes &amp; Contact</h2>
      <p>
        We may update these Terms from time to time; the date above reflects the latest revision, and continued use
        of the platform after a change constitutes acceptance. Questions about these Terms can be sent to{" "}
        <a href="mailto:support@fundednest.in" className="text-accent-a hover:underline">
          support@fundednest.in
        </a>
        .
      </p>
    </LegalPage>
  );
}
