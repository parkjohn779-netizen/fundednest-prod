import { MailCheck } from "lucide-react";
import { AuthCard, AuthFootnotes } from "@/components/site/AuthCard";
import { Suspense } from "react";
import { VerifyEmailResult } from "@/components/site/VerifyEmailResult";

export const metadata = { title: "Verify Email — FundedNest" };

export default function VerifyEmailPage() {
  return (
    <>
      <AuthCard icon={<MailCheck size={26} />}>
        <Suspense>
        <VerifyEmailResult />
      </Suspense>
      </AuthCard>
      <AuthFootnotes />
    </>
  );
}
