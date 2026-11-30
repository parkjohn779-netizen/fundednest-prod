import { API_URL } from "@/lib/config";
export interface PublicPayout {
  initials: string;
  country?: string;
  accountSize: number;
  amount: number;
  paidAt: string;
}

/** Null means the feed couldn't be loaded, which callers must not show as "no payouts". */
export async function fetchPublicPayouts(): Promise<PublicPayout[] | null> {
  try {
    const res = await fetch(`${API_URL}/payouts/public`, {
      next: { revalidate: 60 },
    });
    if (!res.ok) throw new Error("Payouts fetch failed");
    const json = await res.json();
    return json.data as PublicPayout[];
  } catch {
    return null;
  }
}

export interface PayoutCertificateRecord {
  certId: string;
  traderName: string;
  country: string;
  accountSize: number;
  payoutAmount: number;
  currency: string;
  payoutDate: string;
  profitSplit: number;
  paymentMethod: string;
  status: "paid";
}

/** Named, individually-issued payout certificates - distinct from fetchPublicPayouts's anonymized live feed. See PayoutCertificate model. */
export async function fetchPayoutCertificates(): Promise<PayoutCertificateRecord[]> {
  try {
    const res = await fetch(`${API_URL}/certificates/payouts/public`, {
      next: { revalidate: 60 },
    });
    if (!res.ok) throw new Error("Payout certificates fetch failed");
    const json = await res.json();
    return json.data as PayoutCertificateRecord[];
  } catch {
    return [];
  }
}
