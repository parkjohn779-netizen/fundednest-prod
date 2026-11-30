import { Award, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { TradingAccount } from "@/lib/types";
import { useFetch } from "@/hooks/useFetch";
import { SITE_URL } from "@/lib/config";

interface CertificateRecord {
  certId: string;
  issuedAt: string;
}

export function Certificate({ account, traderName }: { account: TradingAccount; traderName: string }) {
  const { data: cert } = useFetch<CertificateRecord | null>(`/certificates/account/${account._id}`);
  const issuedDate = new Date(cert?.issuedAt ?? account.createdAt).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });

  return (
    <div className="break-inside-avoid">
      <div
        className="relative overflow-hidden rounded-[var(--radius)] border border-[#c9a24a]/50 bg-[#b3923f] p-1"
      >
        <div
          className="relative rounded-[14px] bg-[#f4ecd8] px-10 py-12 text-center"
        >
          {/* Corner flourishes */}
          <span className="absolute left-4 top-4 h-8 w-8 border-l-2 border-t-2 border-[#8a6f2f]/50" />
          <span className="absolute right-4 top-4 h-8 w-8 border-r-2 border-t-2 border-[#8a6f2f]/50" />
          <span className="absolute bottom-4 left-4 h-8 w-8 border-b-2 border-l-2 border-[#8a6f2f]/50" />
          <span className="absolute bottom-4 right-4 h-8 w-8 border-b-2 border-r-2 border-[#8a6f2f]/50" />

          <p className="text-[11px] font-bold uppercase tracking-[0.35em] text-[#8a6f2f]">FundedNest</p>
          <div className="mx-auto mt-5 flex h-16 w-16 items-center justify-center rounded-full border-2 border-[#8a6f2f]/60 bg-[#d4b45c] text-[#3a2f10]">
            <Award size={28} />
          </div>

          <p className="mt-6 text-xs font-semibold uppercase tracking-[0.3em] text-[#8a6f2f]">Certificate of Achievement</p>
          <h2 className="font-display mt-3 text-3xl font-bold text-[#2a2210] sm:text-4xl">{traderName}</h2>

          <p className="mx-auto mt-5 max-w-md text-sm leading-relaxed text-[#5a4f30]">
            has successfully completed the FundedNest evaluation and been awarded a funded trading account, entrusted with{" "}
            <span className="font-semibold text-[#2a2210]">${account.accountSize.toLocaleString()}</span> in capital under account{" "}
            <span className="font-semibold text-[#2a2210]">{account.accountNumber}</span>, with a profit split of up to{" "}
            <span className="font-semibold text-[#2a2210]">{account.profitSplit}%</span>.
          </p>

          <div className="mx-auto mt-8 flex max-w-sm items-center justify-between border-t border-[#8a6f2f]/30 pt-5 text-left">
            <div>
              <p className="text-[10px] uppercase tracking-wide text-[#8a6f2f]">Date Issued</p>
              <p className="text-sm font-semibold text-[#2a2210]">{issuedDate}</p>
            </div>
            <ShieldCheck size={18} className="text-[#8a6f2f]" />
            <div className="text-right">
              <p className="text-[10px] uppercase tracking-wide text-[#8a6f2f]">Verification ID</p>
              <p className="font-mono text-sm font-semibold text-[#2a2210]">{cert?.certId ?? "Pending"}</p>
            </div>
          </div>

          {cert && (
            <p className="mt-4 text-[11px] text-[#8a6f2f]">
              Verify at {SITE_URL.replace(/^https?:\/\//, "")}/verify/{cert.certId}
            </p>
          )}
        </div>
      </div>

      <div className="mt-4 flex justify-center print:hidden">
        <Button variant="secondary" size="sm" onClick={() => window.print()}>
          Print / Save as PDF
        </Button>
      </div>
    </div>
  );
}
