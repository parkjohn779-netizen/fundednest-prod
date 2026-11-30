"use client";

import { useForm } from "react-hook-form";
import { useRouter } from "next/navigation";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Input, Label } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { api, ApiError } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import { toast } from "@/store/toastStore";

interface PasswordForm {
  currentPassword: string;
  newPassword: string;
}

export function ChangePasswordCard() {
  const router = useRouter();
  const clearSession = useAuthStore((s) => s.clearSession);
  const { register, handleSubmit, reset, formState } = useForm<PasswordForm>();

  async function onSubmit(values: PasswordForm) {
    try {
      await api.post("/auth/change-password", values);
      reset();
      // Changing a password ends every session, this one included.
      clearSession();
      toast.success("Password changed. Please log in again.");
      router.replace("/login");
    } catch (err) {
      toast.error("Couldn't change your password", err instanceof ApiError ? err.message : undefined);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Change Password</CardTitle>
      </CardHeader>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <p className="text-sm text-muted">This signs you out everywhere and revokes your API keys.</p>
        <div>
          <Label htmlFor="currentPassword">Current password</Label>
          <Input id="currentPassword" type="password" autoComplete="current-password" {...register("currentPassword", { required: true })} />
        </div>
        <div>
          <Label htmlFor="newPassword">New password</Label>
          <Input id="newPassword" type="password" autoComplete="new-password" {...register("newPassword", { required: true })} />
        </div>
        <Button type="submit" disabled={formState.isSubmitting}>
          Change Password
        </Button>
      </form>
    </Card>
  );
}
