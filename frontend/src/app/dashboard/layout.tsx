import { AuthGuard } from "@/components/dashboard/AuthGuard";
import { DashboardShell } from "@/components/dashboard/DashboardShell";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard allow="trader">
      <DashboardShell>{children}</DashboardShell>
    </AuthGuard>
  );
}
