"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Input, Label } from "@/components/ui/Input";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { Button } from "@/components/ui/Button";
import { ArrowRight, BadgeCheck, ChartNoAxesCombined, Mail, ShieldCheck, Zap } from "lucide-react";
import { AuthCard, AuthFootnotes } from "./AuthCard";
import { api, ApiError } from "@/lib/api";
import { useAuthStore, AuthUser } from "@/store/authStore";

const schema = z.object({
  email: z.string().email("Enter a valid email"),
  password: z.string().min(1, "Password is required"),
});

type FormValues = z.infer<typeof schema>;

type LoginResponse =
  | { requiresTwoFactor: true; challengeToken: string }
  | { requiresTwoFactor: false; user: AuthUser; accessToken: string; refreshToken: string };

interface TwoFactorLoginResponse {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
}

function redirectForUser(router: ReturnType<typeof useRouter>, user: AuthUser) {
  if (user.mustResetPassword) {
    router.push("/reset-required");
  } else if (["admin", "super_admin", "risk_manager", "support"].includes(user.role)) {
    router.push("/admin");
  } else {
    router.push("/dashboard");
  }
}

export function LoginForm() {
  const router = useRouter();
  const setSession = useAuthStore((s) => s.setSession);
  const [serverError, setServerError] = useState<string | null>(null);
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [verifying, setVerifying] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  async function onSubmit(values: FormValues) {
    setServerError(null);
    try {
      const data = await api.post<LoginResponse>("/auth/login", values, { auth: false });

      if (data.requiresTwoFactor) {
        setChallengeToken(data.challengeToken);
        return;
      }

      setSession(data);
      redirectForUser(router, data.user);
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    }
  }

  async function submitTwoFactor() {
    if (!challengeToken) return;
    setServerError(null);
    setVerifying(true);
    try {
      const data = await api.post<TwoFactorLoginResponse>("/auth/login/2fa", { challengeToken, code }, { auth: false });
      setSession(data);
      redirectForUser(router, data.user);
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : "Invalid code. Try again.");
    } finally {
      setVerifying(false);
    }
  }

  if (challengeToken) {
    return (
      <>
        <AuthCard
          icon={<ShieldCheck size={26} />}
          title="Two-factor verification"
          subtitle="Enter the 6-digit code from your authenticator app, or one of your backup codes."
        >
          <div className="space-y-5">
            <div>
              <Label htmlFor="code">Verification code</Label>
              <Input
                id="code"
                autoFocus
                autoComplete="one-time-code"
                placeholder="123456"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submitTwoFactor()}
                className="text-center font-mono text-lg tracking-[0.4em]"
              />
            </div>

            {serverError && (
              <p role="alert" className="text-sm text-danger">
                {serverError}
              </p>
            )}

            <Button size="lg" className="w-full" disabled={verifying || code.length < 6} onClick={submitTwoFactor}>
              {verifying ? "Verifying…" : "Verify & Log In"}
            </Button>
            <button
              type="button"
              onClick={() => {
                setChallengeToken(null);
                setCode("");
                setServerError(null);
              }}
              className="w-full text-center text-sm text-muted hover:text-white"
            >
              Back to login
            </button>
          </div>
        </AuthCard>
        <AuthFootnotes />
      </>
    );
  }

  return (
    <>
      <AuthCard
        icon={<ChartNoAxesCombined size={26} />}
        title="Trader Portal Login"
        subtitle="Access your simulated funded account, evaluation dashboard and payouts."
      >
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
          <div>
            <Label htmlFor="email">Email address</Label>
            <div className="relative">
              <Mail size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-2" aria-hidden="true" />
              <Input id="email" type="email" autoComplete="email" placeholder="trader@example.com" className="pl-10" aria-invalid={Boolean(errors.email)} {...register("email")} />
            </div>
            {errors.email && <p className="mt-1.5 text-xs text-danger">{errors.email.message}</p>}
          </div>
          <div>
            <div className="flex items-center justify-between">
              <Label htmlFor="password">Password</Label>
              <a href="/forgot-password" className="mb-1.5 text-[13px] font-medium text-accent-a hover:underline">
                Forgot password?
              </a>
            </div>
            <PasswordInput id="password" autoComplete="current-password" placeholder="••••••••" aria-invalid={Boolean(errors.password)} {...register("password")} />
            {errors.password && <p className="mt-1.5 text-xs text-danger">{errors.password.message}</p>}
          </div>

          {serverError && (
            <p role="alert" className="rounded-[var(--radius)] border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-sm text-danger">
              {serverError}
            </p>
          )}

          <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? "Signing in…" : "Log In"} {!isSubmitting && <ArrowRight size={18} />}
          </Button>
        </form>

        <div className="well mt-6 flex items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-accent-b/10 text-accent-b">
              <BadgeCheck size={18} aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-semibold text-white">Up to 90% profit split</p>
              <p className="text-xs text-muted">Starting at 80%, rising as you scale</p>
            </div>
          </div>
          <span className="hidden shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-white/[0.05] px-3 py-1 text-xs font-semibold text-accent-b sm:flex">
            <Zap size={13} aria-hidden="true" /> Instant setup
          </span>
        </div>

        <p className="mt-6 text-center text-sm text-muted">
          New trader?{" "}
          <a href="/register" className="font-semibold text-accent-a hover:underline">
            Start a Funded Challenge
          </a>
        </p>
      </AuthCard>
      <AuthFootnotes />
    </>
  );
}
