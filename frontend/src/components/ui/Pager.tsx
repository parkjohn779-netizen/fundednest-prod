import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "./Button";
import { Pagination } from "@/hooks/usePaginatedFetch";

export function Pager({ pagination, page, onPageChange }: { pagination: Pagination | null; page: number; onPageChange: (page: number) => void }) {
  if (!pagination || pagination.totalPages <= 1) return null;

  return (
    <div className="mt-4 flex items-center justify-between gap-4 text-sm text-muted">
      <span>
        Page {pagination.page} of {pagination.totalPages} · {pagination.total.toLocaleString()} total
      </span>
      <div className="flex items-center gap-2">
        <Button variant="secondary" size="sm" onClick={() => onPageChange(page - 1)} disabled={page <= 1}>
          <ChevronLeft size={15} />
          Prev
        </Button>
        <Button variant="secondary" size="sm" onClick={() => onPageChange(page + 1)} disabled={page >= pagination.totalPages}>
          Next
          <ChevronRight size={15} />
        </Button>
      </div>
    </div>
  );
}
