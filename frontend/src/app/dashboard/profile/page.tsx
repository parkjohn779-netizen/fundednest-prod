"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Input, Label } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { useFetch } from "@/hooks/useFetch";
import { api, ApiError } from "@/lib/api";
import { TwoFactorSettings } from "@/components/dashboard/TwoFactorSettings";
import { ChangePasswordCard } from "@/components/dashboard/ChangePasswordCard";
import { useAuthStore } from "@/store/authStore";
import { toast } from "@/store/toastStore";
import { confirmAction } from "@/store/confirmStore";
import { PageLoadingSkeleton } from "@/components/ui/PageLoadingSkeleton";

interface FullProfile {
  fullName: string;
  email: string;
  mobile?: string;
  country?: string;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  twoFactorEnabled?: boolean;
}

export default function ProfilePage() {
  const router = useRouter();
  const clearSession = useAuthStore((s) => s.clearSession);
  const { data: profile, loading: profileLoading, error: profileError, reload } = useFetch<FullProfile>("/users/me");
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signingOutAll, setSigningOutAll] = useState(false);

  const { register, handleSubmit, reset, formState } = useForm<FullProfile>();

  async function signOutAllDevices() {
    const result = await confirmAction({
      title: "Sign out of all devices?",
      description: "Every device currently logged into your account, including this one, will be signed out immediately.",
      confirmLabel: "Sign Out Everywhere",
      tone: "danger",
    });
    if (!result.confirmed) return;

    setSigningOutAll(true);
    try {
      await api.post("/auth/logout-all");
      clearSession();
      router.replace("/login");
    } catch (err) {
      toast.error("Failed to sign out of all devices", err instanceof ApiError ? err.message : undefined);
      setSigningOutAll(false);
    }
  }

  useEffect(() => {
    if (profile) reset(profile);
  }, [profile, reset]);

  async function onSubmit(values: FullProfile) {
    setError(null);
    setSaved(false);
    try {
      await api.patch("/users/me", {
        fullName: values.fullName,
        mobile: values.mobile,
        country: values.country,
        address: values.address,
        city: values.city,
        state: values.state,
        postalCode: values.postalCode,
      });
      setSaved(true);
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update profile");
    }
  }

  if (profileLoading) return <PageLoadingSkeleton withStats={false} />;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground">Profile</h1>

      {profileError && (
        <div className="rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
          Couldn&apos;t load your profile ({profileError}).{" "}
          <button className="underline" onClick={() => reload()}>
            Try again
          </button>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Personal Information</CardTitle>
        </CardHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <Label htmlFor="fullName">Full Name</Label>
            <Input id="fullName" {...register("fullName")} />
          </div>
          <div>
            <Label htmlFor="email">Email</Label>
            <Input id="email" disabled {...register("email")} />
          </div>
          <div>
            <Label htmlFor="mobile">Mobile</Label>
            <Input id="mobile" {...register("mobile")} />
          </div>
          <div>
            <Label htmlFor="country">Country</Label>
            <Input id="country" {...register("country")} />
          </div>
          <div>
            <Label htmlFor="address">Address</Label>
            <Input id="address" {...register("address")} />
          </div>
          <div>
            <Label htmlFor="city">City</Label>
            <Input id="city" {...register("city")} />
          </div>
          <div>
            <Label htmlFor="state">State</Label>
            <Input id="state" {...register("state")} />
          </div>
          <div>
            <Label htmlFor="postalCode">Postal Code</Label>
            <Input id="postalCode" {...register("postalCode")} />
          </div>

          <div className="sm:col-span-2">
            {error && <p className="mb-3 text-sm text-danger">{error}</p>}
            {saved && <p className="mb-3 text-sm text-success">Profile updated.</p>}
            <Button type="submit" disabled={formState.isSubmitting}>
              {formState.isSubmitting ? "Saving..." : "Save Changes"}
            </Button>
          </div>
        </form>
      </Card>

      <ChangePasswordCard />

      <TwoFactorSettings enabled={profile?.twoFactorEnabled ?? false} onChange={reload} />

      <Card>
        <CardHeader>
          <CardTitle>Sessions</CardTitle>
        </CardHeader>
        <div className="flex items-center justify-between gap-4">
          <p className="text-sm text-muted">
            Sign out of your account on every device where you&apos;re currently logged in. Use this if you think your account may have
            been accessed by someone else.
          </p>
          <Button variant="danger" onClick={signOutAllDevices} disabled={signingOutAll} className="shrink-0">
            {signingOutAll ? "Signing out..." : "Sign Out Everywhere"}
          </Button>
        </div>
      </Card>
    </div>
  );
}
