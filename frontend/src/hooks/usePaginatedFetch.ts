"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface PaginatedResponse<T> {
  items: T[];
  pagination: Pagination;
}

/**
 * Sibling to useFetch, for endpoints that return the shared
 * `paginatedResult()` shape (backend: common/utils/pagination.ts) instead of
 * a bare array. Tracks page state itself and refetches on page change -
 * useFetch has no concept of pages, and building that by hand at every call
 * site would mean re-deriving the same page-state-plus-refetch logic for
 * every one of these lists.
 */
export function usePaginatedFetch<T>(basePath: string | null, limit = 20, deps: unknown[] = []) {
  const [page, setPage] = useState(1);

  // A filter/search change at the call site should always land back on page
  // 1 - otherwise "page 4 of 12" from the previous filter silently persists
  // as an out-of-range request against the new, likely-shorter result set.
  // Adjusting state directly during render (React's documented pattern for
  // "reset state when a prop changes") instead of in an effect avoids an
  // extra cascading render.
  const depsKey = JSON.stringify(deps);
  const [prevDepsKey, setPrevDepsKey] = useState(depsKey);
  if (depsKey !== prevDepsKey) {
    setPrevDepsKey(depsKey);
    setPage(1);
  }

  const [items, setItems] = useState<T[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // See useFetch's identical guard - lets a response check whether it's
  // still the most recent request before applying itself, so a slower,
  // now-stale request (e.g. a fast page-change or filter edit firing a new
  // request before the previous one resolves) can't overwrite what the
  // newer request already correctly rendered.
  const requestSeq = useRef(0);

  const reload = useCallback(async () => {
    const seq = ++requestSeq.current;
    if (!basePath) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const separator = basePath.includes("?") ? "&" : "?";
      const result = await api.get<PaginatedResponse<T>>(`${basePath}${separator}page=${page}&limit=${limit}`);
      if (seq !== requestSeq.current) return;
      setItems(result.items);
      setPagination(result.pagination);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setError(err instanceof Error ? err.message : "Failed to load");
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/use-memo
  }, [basePath, page, limit, ...deps]);

  useEffect(() => {
    reload();
  }, [reload]);

  return { items, pagination, loading, error, page, setPage, reload };
}
