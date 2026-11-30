import { Container } from "@/components/ui/Container";
import { Skeleton } from "@/components/ui/Skeleton";

// Backs the no-store fetch to /api/certificates/verify/[certId] in
// page.tsx - this route is intentionally never cached (trust depends on a
// fresh server check), so a loading state matters more here than on most
// public pages.
export default function VerifyLoading() {
  return (
    <div className="py-20">
      <Container className="max-w-xl">
        <div className="panel flex flex-col items-center p-8 text-center">
          <Skeleton className="h-10 w-10 rounded-full" />
          <Skeleton className="mt-5 h-3 w-40" />
          <Skeleton className="mt-3 h-7 w-56" />
          <Skeleton className="mt-4 h-4 w-64" />
          <div className="mt-6 grid w-full max-w-sm grid-cols-2 gap-4 border-t border-surface-border pt-6">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="space-y-1.5 text-left">
                <Skeleton className="h-2.5 w-16" />
                <Skeleton className="h-4 w-20" />
              </div>
            ))}
          </div>
        </div>
      </Container>
    </div>
  );
}
