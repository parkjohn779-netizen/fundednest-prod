"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";

export function VerifyEmailResult() {
  const token = useSearchParams().get("token");
  const [message, setMessage] = useState(token ? "Verifying your email…" : "This verification link is missing its token.");
  const started = useRef(false);

  useEffect(() => {
    // Tokens are single use, so a repeated effect run must not spend it twice.
    if (!token || started.current) return;
    started.current = true;

    api
      .post("/auth/verify-email", { token }, { auth: false })
      .then(() => {
        setMessage("Your email is verified.");
        const { user } = useAuthStore.getState();
        if (user) useAuthStore.setState({ user: { ...user, isEmailVerified: true } });
      })
      .catch((err) => setMessage(err instanceof ApiError ? err.message : "Something went wrong. Try again."));
  }, [token]);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-foreground">Email verification</h1>
      <p role="status" className="text-sm text-muted">
        {message}
      </p>
      <Link href="/dashboard" className="text-sm font-medium text-accent-a hover:underline">
        Go to your dashboard
      </Link>
    </div>
  );
}
