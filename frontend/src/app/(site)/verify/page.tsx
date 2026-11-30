"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Container, SectionHeading } from "@/components/ui/Container";
import { Card } from "@/components/ui/Card";
import { Input, Label } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Award } from "lucide-react";

/**
 * The bare /verify landing referenced across the site (trust page, about,
 * education) - previously a 404, which is a terrible look for the one URL
 * whose entire job is proving certificates are checkable. Takes a
 * certificate ID and routes to the server-verified /verify/[certId] page.
 */
export default function VerifyLandingPage() {
  const router = useRouter();
  const [certId, setCertId] = useState("");

  function submit() {
    const trimmed = certId.trim();
    if (!trimmed) return;
    router.push(`/verify/${encodeURIComponent(trimmed)}`);
  }

  return (
    <div className="py-20">
      <Container className="max-w-xl">
        <SectionHeading
          level="h1"
          eyebrow="Certificate Verification"
          title="Verify a FundedNest certificate"
          center={false}
        />
        <p className="mt-4 text-sm leading-relaxed text-muted">
          Every funded-trader, phase-clearance, and payout certificate we issue carries a unique ID. Enter it below
          and it is checked directly against our server — not a client-side image or a cached copy. If a certificate
          ID doesn&apos;t verify here, it wasn&apos;t issued by us.
        </p>

        <Card className="mt-8">
          <div className="flex h-10 w-10 items-center justify-center rounded-[var(--radius)] bg-accent-a/10 text-accent-a">
            <Award size={20} />
          </div>
          <div className="mt-4">
            <Label htmlFor="certId">Certificate ID</Label>
            <Input
              id="certId"
              type="text"
              value={certId}
              onChange={(e) => setCertId(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") submit();
              }}
              placeholder="e.g. FN-CERT-1A2B3C4D"
            />
          </div>
          <Button className="mt-4 w-full" onClick={submit} disabled={!certId.trim()}>
            Verify Certificate
          </Button>
        </Card>
      </Container>
    </div>
  );
}
