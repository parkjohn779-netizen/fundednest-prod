import Link from "next/link";
import { LegalPage } from "@/components/site/LegalPage";

export const metadata = {
  title: "Risk Disclosure — FundedNest",
  description:
    "FundedNest's simulated trading environment, program fee, and risk disclosures — what our evaluations are, what they aren't, and the risks involved.",
  alternates: { canonical: "/risk-disclosure" },
};

export default function RiskDisclosurePage() {
  return (
    <LegalPage title="Risk Disclosure" path="/risk-disclosure" updated="July 2026">
      <p>
        This page explains, in plain terms, what a FundedNest evaluation and funded account actually are, what
        they are not, and the risks involved in participating. Read it alongside our{" "}
        <Link href="/terms" className="text-accent-a hover:underline">
          Terms of Service
        </Link>{" "}
        and{" "}
        <Link href="/refund-policy" className="text-accent-a hover:underline">
          No-Refund Policy
        </Link>
        .
      </p>

      <h2 className="text-base font-semibold text-foreground">Simulated Trading Environment</h2>
      <p>
        Every FundedNest account — evaluation and funded alike — operates in a simulated trading environment.
        Price data is real-time and unaltered (see{" "}
        <Link href="/trust" className="text-accent-a hover:underline">
          Trust &amp; Security
        </Link>
        ), but no order you place is routed to a live exchange, broker, or liquidity provider. Trades are booked
        internally against FundedNest&apos;s own capital and evaluated by our rule engine. This is what lets us
        offer instant funding, no time limits, and rule sets a real-money broker relationship couldn&apos;t support.
        The services described on this site are provided for educational and skill-evaluation purposes, not as a
        venue for executing trades on live financial markets.
      </p>

      <h2 className="text-base font-semibold text-foreground">No Investment Advice or Solicitation</h2>
      <p>
        Nothing published by FundedNest — on this website, in the platform, or in any communication from us — is
        investment advice, and none of it should be read as a recommendation to buy, sell, or hold any financial
        instrument, security, currency pair, commodity, or digital asset. We are not a registered investment
        adviser, and no content here is tailored to your individual financial situation.
      </p>

      <h2 className="text-base font-semibold text-foreground">No Broker, Custodian, or Financial Intermediary Relationship</h2>
      <p>
        FundedNest does not act as a broker, dealer, custodian, or financial intermediary of any kind. We do not
        hold client funds on your behalf, execute trades on a live market, or provide access to real brokerage
        accounts. Purchasing and participating in an evaluation does not create a brokerage, custodial, or advisory
        relationship between you and FundedNest.
      </p>

      <h2 className="text-base font-semibold text-foreground">Program Fees Are Not Investments</h2>
      <p>
        Fees paid for a challenge, add-on, or reset are service fees for access to a simulated evaluation and
        related platform services — they are not a deposit, not client funds, and not an investment of any kind.
        They earn no interest, carry no expectation of return, and are not held on your behalf. These fees go
        toward our own operating and administrative costs: engineering, market data, risk infrastructure, support,
        and platform maintenance. All fees are final and non-refundable, per our{" "}
        <Link href="/refund-policy" className="text-accent-a hover:underline">
          No-Refund Policy
        </Link>
        .
      </p>

      <h2 className="text-base font-semibold text-foreground">No Offer to Buy or Sell Any Financial Instrument</h2>
      <p>
        Nothing on this website, in our marketing materials, or within the platform constitutes an offer or
        solicitation to buy, sell, or trade futures, options, CFDs, forex, equities, cryptocurrency, or any other
        financial instrument. Performance figures, payout totals, and trader results shown on this site (including
        the{" "}
        <Link href="/payouts" className="text-accent-a hover:underline">
          Payouts
        </Link>{" "}
        page) reflect simulated trading performance and real payouts made under our profit-split program — they are
        not, and should not be understood as, investment returns.
      </p>

      <h2 className="text-base font-semibold text-foreground">General Risk Warning</h2>
      <p>
        Trading — simulated or otherwise — carries substantial risk, and a strategy that performs well under
        leverage in a simulated environment will not necessarily behave the same way against real-world execution,
        slippage, and liquidity conditions. Past performance, simulated or real, is never a guarantee of future
        results. Before purchasing an evaluation, consider your own experience, objectives, and risk tolerance.
      </p>
    </LegalPage>
  );
}
