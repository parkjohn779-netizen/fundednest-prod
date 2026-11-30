import { KeyRound } from "lucide-react";
import { AuthCard, AuthFootnotes } from "@/components/site/AuthCard";
import { ForgotPasswordForm } from "@/components/site/ForgotPasswordForm";

export const metadata = { title: "Forgot Password — FundedNest" };

export default function ForgotPasswordPage() {
  return (
    <>
      <AuthCard icon={<KeyRound size={26} />}>
        <ForgotPasswordForm />
      </AuthCard>
      <AuthFootnotes />
    </>
  );
}
