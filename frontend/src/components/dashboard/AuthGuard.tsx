"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuthStore, AuthUser } from "@/store/authStore";
import { CenteredSpinner } from "@/components/ui/CenteredSpinner";

const TRADER_ROLES: AuthUser["role"][] = ["trader"];
const ADMIN_ROLES: AuthUser["role"][] = ["admin", "super_admin", "risk_manager", "support"];

export function AuthGuard({ children, allow }: { children: React.ReactNode; allow: "trader" | "admin" }) {
  const router = useRouter();
  const { user, accessToken } = useAuthStore();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const timeout = setTimeout(() => setReady(true), 50); // let zustand persist rehydrate
    return () => clearTimeout(timeout);
  }, []);

  useEffect(() => {
    if (!ready) return;

    if (!accessToken || !user) {
      router.replace("/login");
      return;
    }

    if (user.mustResetPassword) {
      router.replace("/reset-required");
      return;
    }

    const allowedRoles = allow === "trader" ? TRADER_ROLES : ADMIN_ROLES;
    if (!allowedRoles.includes(user.role)) {
      router.replace(allow === "trader" ? "/admin" : "/dashboard");
    }
  }, [ready, accessToken, user, allow, router]);

  if (!ready || !accessToken || !user) {
    return <CenteredSpinner />;
  }

  return <>{children}</>;
}
