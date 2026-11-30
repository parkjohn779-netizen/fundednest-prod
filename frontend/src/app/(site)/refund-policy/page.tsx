import Link from "next/link";
import { LegalPage } from "@/components/site/LegalPage";

export const metadata = {
  title: "No-Refund Policy — FundedNest",
  description: "All FundedNest challenge fees and add-on purchases are final and non-refundable.",
  alternates: { canonical: "/refund-policy" },
};

export default function RefundPolicyPage() {
  return (
    <LegalPage title="No-Refund Policy" path="/refund-policy" updated="August 2026">
      <p>
        <strong>All purchases on FundedNest are final.</strong> Challenge fees, evaluation fees, and add-on
        purchases (account reset, loss protection, fast track) are non-refundable from the moment payment is
        completed — regardless of whether trading activity has begun on the account.
      </p>
      <p>
        Challenge and add-on fees are service fees paid to FundedNest for immediate access to a
        simulated evaluation environment, its live market data, and its rule engine. Because access to the service
        is delivered in full at the moment of purchase, the fee is earned on delivery and no portion of it is
        refundable — including for unused accounts, failed evaluations, breached accounts, or a change of mind.
      </p>
      <p>
        The only exceptions are duplicate or demonstrably erroneous charges for the same purchase (for example, a
        payment provider double-billing a single checkout), which we will correct upon verification, and any
        non-waivable rights you may hold under applicable law. Contact{" "}
        <a href="mailto:support@fundednest.in" className="text-accent-a hover:underline">
          support@fundednest.in
        </a>{" "}
        with your invoice number in those cases.
      </p>
      <p>
        Initiating a chargeback on a correctly-charged fee is a breach of our{" "}
        <Link href="/terms" className="text-accent-a hover:underline">
          Terms of Service
        </Link>{" "}
        and results in immediate suspension of all associated accounts.
      </p>
      <p>
        Funded account payouts are governed by the payout policy on your dashboard and are unrelated to purchase
        refunds. Fees are not deposits or investments and are not refundable as a matter of investor protection
        law — see our{" "}
        <Link href="/risk-disclosure" className="text-accent-a hover:underline">
          Risk Disclosure
        </Link>{" "}
        for more.
      </p>
    </LegalPage>
  );
}
