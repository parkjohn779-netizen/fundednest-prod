"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Input, Label } from "@/components/ui/Input";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { Button } from "@/components/ui/Button";
import { ArrowRight, CandlestickChart, CheckCircle2, Circle } from "lucide-react";
import { AuthCard } from "./AuthCard";
import { api, ApiError } from "@/lib/api";
import { useAuthStore, AuthUser } from "@/store/authStore";

const schema = z
  .object({
    fullName: z.string().min(2, "Enter your full name"),
    email: z.string().email("Enter a valid email"),
    password: z.string().min(8, "At least 8 characters"),
    confirmPassword: z.string().min(1, "Confirm your password"),
    mobile: z.string().optional(),
    agreeToTerms: z.boolean().refine((val) => val === true, { message: "You must agree to the Terms and Privacy Policy" }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords don't match",
    path: ["confirmPassword"],
  });

type FormValues = z.infer<typeof schema>;

interface RegisterResponse {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
}

export function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const planId = searchParams.get("plan");
  const referralCode = searchParams.get("ref");
  const setSession = useAuthStore((s) => s.setSession);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    control,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });
  const password = useWatch({ control, name: "password" }) ?? "";

  async function onSubmit(values: FormValues) {
    setServerError(null);
    try {
      // react-hook-form submits "" for an untouched optional field, not
      // undefined - the backend's min-length check on mobile rejects that
      // empty string, so an omitted payload key is what "optional" requires.
      const payload: Record<string, string> = { fullName: values.fullName, email: values.email, password: values.password };
      if (values.mobile) payload.mobile = values.mobile;
      if (referralCode) payload.referralCode = referralCode;

      const data = await api.post<RegisterResponse>("/auth/register", payload, { auth: false });
      setSession(data);

      if (planId) {
        // Kick straight into checkout for the plan they picked before
        // registering - no reason to make them find it again from scratch.
        router.push(`/checkout/${planId}`);
        return;
      }

      router.push("/dashboard");
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    }
  }

  return (
    <AuthCard
      icon={<CandlestickChart size={26} />}
      title="Start your trader evaluation"
      subtitle="Create your profile, then choose an account size and challenge."
      className="max-w-[500px]"
    >
      {referralCode && (
        <p className="mb-5 rounded-[var(--radius)] border border-accent-b/30 bg-accent-b/10 px-3.5 py-2.5 text-xs text-accent-b">
          You were referred with code <span className="font-mono font-semibold">{referralCode}</span>
        </p>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
        <div>
          <Label htmlFor="fullName">Full Name</Label>
          <Input id="fullName" autoComplete="name" placeholder="Alex Mercer" aria-invalid={Boolean(errors.fullName)} {...register("fullName")} />
          {errors.fullName && <p className="mt-1.5 text-xs text-danger">{errors.fullName.message}</p>}
        </div>
        <div>
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" autoComplete="email" placeholder="trader@example.com" aria-invalid={Boolean(errors.email)} {...register("email")} />
          {errors.email && <p className="mt-1.5 text-xs text-danger">{errors.email.message}</p>}
        </div>
        <div>
          <Label htmlFor="mobile">Mobile (optional)</Label>
          <Input id="mobile" type="tel" autoComplete="tel" placeholder="+91 98765 43210" {...register("mobile")} />
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <Label htmlFor="password">Password</Label>
            <PasswordInput id="password" autoComplete="new-password" placeholder="••••••••" aria-invalid={Boolean(errors.password)} {...register("password")} />
            {errors.password && <p className="mt-1.5 text-xs text-danger">{errors.password.message}</p>}
          </div>
          <div>
            <Label htmlFor="confirmPassword">Confirm Password</Label>
            <PasswordInput id="confirmPassword" autoComplete="new-password" placeholder="••••••••" aria-invalid={Boolean(errors.confirmPassword)} {...register("confirmPassword")} />
            {errors.confirmPassword && <p className="mt-1.5 text-xs text-danger">{errors.confirmPassword.message}</p>}
          </div>
        </div>

        <PasswordStrength password={password} />

        <div>
          <label className="flex items-start gap-3 text-[13px] leading-relaxed text-muted">
            <input type="checkbox" className="mt-0.5 h-[18px] w-[18px] shrink-0 cursor-pointer rounded accent-[#4f46e5]" {...register("agreeToTerms")} />
            <span>
              I accept the{" "}
              <a href="/terms" target="_blank" className="text-accent-b hover:underline">
                Terms of Service
              </a>
              ,{" "}
              <a href="/risk-disclosure" target="_blank" className="text-accent-b hover:underline">
                Risk Disclosure
              </a>{" "}
              and{" "}
              <a href="/privacy" target="_blank" className="text-accent-b hover:underline">
                Privacy Policy
              </a>
              .
            </span>
          </label>
          {errors.agreeToTerms && <p className="mt-1.5 text-xs text-danger">{errors.agreeToTerms.message}</p>}
        </div>

        {serverError && (
          <p role="alert" className="rounded-[var(--radius)] border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-sm text-danger">
            {serverError}
          </p>
        )}

        <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? "Creating account…" : "Create Account"} {!isSubmitting && <ArrowRight size={18} />}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-muted">
        Already registered?{" "}
        <a href="/login" className="font-semibold text-accent-a hover:underline">
          Sign in
        </a>
      </p>
    </AuthCard>
  );
}

const CHECKS = [
  { label: "8+ characters", test: (p: string) => p.length >= 8 },
  { label: "Uppercase letter", test: (p: string) => /[A-Z]/.test(p) },
  { label: "At least 1 number", test: (p: string) => /\d/.test(p) },
  { label: "Special character", test: (p: string) => /[^A-Za-z0-9]/.test(p) },
];

const STRENGTH = ["None", "Weak", "Fair", "Good", "Strong"];

/** Guidance only: the server requires 8 characters, and the rest is advice. */
function PasswordStrength({ password }: { password: string }) {
  const passed = CHECKS.filter((c) => c.test(password)).length;
  return (
    <div>
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-2">Password strength</span>
        <span className="font-mono font-semibold uppercase text-slate-300">{STRENGTH[passed]}</span>
      </div>
      <div className="mt-2 grid grid-cols-4 gap-1.5" aria-hidden="true">
        {CHECKS.map((_, i) => (
          <span key={i} className={i < passed ? "h-1 rounded-full bg-brand" : "h-1 rounded-full bg-white/10"} />
        ))}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
        {CHECKS.map((c) => {
          const ok = c.test(password);
          return (
            <li key={c.label} className={ok ? "flex items-center gap-1.5 text-accent-b" : "flex items-center gap-1.5 text-muted-2"}>
              {ok ? <CheckCircle2 size={13} aria-hidden="true" /> : <Circle size={13} aria-hidden="true" />}
              {c.label}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
