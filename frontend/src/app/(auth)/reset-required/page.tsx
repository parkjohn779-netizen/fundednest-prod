import { ShieldCheck } from "lucide-react";
import { AuthCard, AuthFootnotes } from "@/components/site/AuthCard";
import { ResetRequiredForm } from "@/components/site/ResetRequiredForm";

export const metadata = { title: "Reset Password — FundedNest" };

export default function ResetRequiredPage() {
  return (
    <>
      <AuthCard icon={<ShieldCheck size={26} />}>
        <ResetRequiredForm />
      </AuthCard>
      <AuthFootnotes />
    </>
  );
}
