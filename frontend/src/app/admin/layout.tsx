import { AuthGuard } from "@/components/dashboard/AuthGuard";
import { AdminShell } from "@/components/admin/AdminShell";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard allow="admin">
      <AdminShell>{children}</AdminShell>
    </AuthGuard>
  );
}
