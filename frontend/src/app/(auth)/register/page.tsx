import { Suspense } from "react";
import { RegisterForm } from "@/components/site/RegisterForm";
import { RegisterHighlights } from "@/components/site/RegisterHighlights";
import { AuthFootnotes } from "@/components/site/AuthCard";

export const metadata = { title: "Create Account — FundedNest" };

export default function RegisterPage() {
  return (
    <div className="mx-auto grid w-full max-w-6xl items-center gap-12 lg:grid-cols-[1fr_auto]">
      <RegisterHighlights />
      <div className="flex flex-col items-center">
        <Suspense>
          <RegisterForm />
        </Suspense>
        <AuthFootnotes />
      </div>
    </div>
  );
}
