import Link from "next/link";
import { Award, MapPin, ArrowUpRight } from "lucide-react";
import { API_URL } from "@/lib/config";
import { PayoutCertificateRecord } from "@/lib/payoutsData";
import { usd } from "@/lib/format";

/**
 * The site's flagship premium treatment (panel, otherwise reserved
 * for the homepage hero) applied to a real, individually verifiable payout -
 * a "wall of proof" is only as premium as its weakest card, so this gets the
 * same tier of polish as the page that sells the product, not the generic
 * dashboard-card treatment.
 */
export function PayoutCertificateCard({ cert }: { cert: PayoutCertificateRecord }) {
  return (
    <div className="panel group relative flex flex-col overflow-hidden rounded-[var(--radius)] p-6 pt-8 transition-transform duration-300 ease-out hover:-translate-y-1">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent-b text-background">
            <Award size={15} strokeWidth={2.25} />
          </span>
          <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-muted-2">Payout Certificate</p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-success/30 bg-success/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-success">
          <span className="h-1.5 w-1.5 rounded-full bg-success" />
          Verified
        </span>
      </div>

      <div className="mt-6">
        <h3 className="font-display text-xl font-bold leading-tight text-foreground">{cert.traderName}</h3>
        <p className="mt-1 inline-flex items-center gap-1 text-xs text-muted-2">
          <MapPin size={11} />
          {cert.country}
        </p>
      </div>

      <div className="mt-5">
        <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-muted-2">Payout Amount</p>
        <p className="text-accent-a mt-1 font-display text-4xl font-bold tabular-nums">
          {cert.payoutAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          <span className="ml-1.5 align-top text-base font-semibold text-muted-2">{cert.currency}</span>
        </p>
      </div>

      <div className="mt-6 grid grid-cols-3 gap-3 border-t border-surface-border pt-5">
        <div>
          <p className="text-[9px] font-medium uppercase tracking-wide text-muted-2">Account</p>
          <p className="mt-1 font-mono text-xs font-semibold tabular-nums text-foreground">{usd(cert.accountSize)}</p>
        </div>
        <div>
          <p className="text-[9px] font-medium uppercase tracking-wide text-muted-2">Split</p>
          <p className="mt-1 font-mono text-xs font-semibold tabular-nums text-foreground">{cert.profitSplit}%</p>
        </div>
        <div>
          <p className="text-[9px] font-medium uppercase tracking-wide text-muted-2">Paid Via</p>
          <p className="mt-1 truncate text-xs font-semibold text-foreground" title={cert.paymentMethod}>
            {cert.paymentMethod}
          </p>
        </div>
      </div>

      <div className="mt-6 flex items-end justify-between gap-4 border-t border-surface-border pt-5">
        <div className="min-w-0">
          <p className="text-[9px] font-medium uppercase tracking-wide text-muted-2">Certificate ID</p>
          <p className="mt-1 truncate font-mono text-xs text-muted">{cert.certId}</p>
          <p className="mt-1 text-[11px] text-muted-2">
            {new Date(cert.payoutDate).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}
          </p>
          <Link
            href={`/verify/${cert.certId}`}
            className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-accent-a transition-colors hover:text-accent-a/80"
          >
            Verify certificate
            <ArrowUpRight size={13} />
          </Link>
        </div>

        <Link
          href={`/verify/${cert.certId}`}
          className="shrink-0 rounded-[var(--radius)] bg-white p-2 ring-1 ring-inset ring-black/5 transition-transform group-hover:scale-[1.04]"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- a QR code image from our own API, not a candidate for next/image's optimization pipeline */}
          <img src={`${API_URL}/certificates/${cert.certId}/qr.png`} alt={`Scan to verify certificate ${cert.certId}`} width={60} height={60} className="block" />
        </Link>
      </div>
    </div>
  );
}
