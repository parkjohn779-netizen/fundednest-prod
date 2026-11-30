"use client";

import { useAccounts } from "@/hooks/useAccounts";
import { Card } from "@/components/ui/Card";
import { Certificate } from "@/components/dashboard/Certificate";
import { EmptyAccountState } from "@/components/dashboard/EmptyAccountState";
import { PageLoadingSkeleton } from "@/components/ui/PageLoadingSkeleton";
import { useAuthStore } from "@/store/authStore";

export default function CertificatesPage() {
  const { accounts, loading, error } = useAccounts();
  const user = useAuthStore((s) => s.user);

  if (loading) return <PageLoadingSkeleton withStats={false} />;
  if (error) {
    return (
      <div className="rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
        Couldn&apos;t load your accounts ({error}).
      </div>
    );
  }
  if (accounts.length === 0) return <EmptyAccountState />;

  const eligible = accounts.filter((a) => a.phase === "funded" || a.status === "passed");

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground print:hidden">Certificates</h1>

      {eligible.length === 0 ? (
        <Card className="py-16 text-center text-sm text-muted-2 print:hidden">
          Pass an evaluation to unlock your funded trader certificate.
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-2 print:block">
          {eligible.map((acc) => (
            <Certificate key={acc._id} account={acc} traderName={user?.fullName ?? "Trader"} />
          ))}
        </div>
      )}
    </div>
  );
}
