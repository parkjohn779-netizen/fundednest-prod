import { KeyRound } from "lucide-react";
import { AuthCard, AuthFootnotes } from "@/components/site/AuthCard";
import { Suspense } from "react";
import { ResetPasswordForm } from "@/components/site/ResetPasswordForm";

export const metadata = { title: "Reset Password — FundedNest" };

export default function ResetPasswordPage() {
  return (
    <>
      <AuthCard icon={<KeyRound size={26} />}>
        <Suspense>
        <ResetPasswordForm />
      </Suspense>
      </AuthCard>
      <AuthFootnotes />
    </>
  );
}
