"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

export function useFetch<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Bumped on every reload() call so a response can check "am I still the
  // most recent request" before applying itself - without this, whichever
  // of two in-flight requests happens to resolve *last* wins regardless of
  // which was actually started last (e.g. switching accounts fires a new
  // request before the previous account's is done; if that older request's
  // response lands second, it silently overwrites the current account's
  // already-correct data with the previous account's).
  const requestSeq = useRef(0);
  // What the data on screen was loaded for. Refreshing that same thing happens
  // in the background: dropping to a spinner would unmount whatever is showing,
  // which on the terminal means the chart, order form and any open modal.
  const loadedKey = useRef<string | null>(null);

  const reload = useCallback(async () => {
    const seq = ++requestSeq.current;
    if (!path) {
      // Previously returned here without clearing `loading`, which starts
      // `true` - a page that renders on `loading` while conditionally
      // passing `path: null` (e.g. waiting on a selected account id) would
      // spin on that skeleton forever instead of ever reaching its actual
      // empty state.
      setLoading(false);
      return;
    }
    const key = JSON.stringify([path, ...deps]);
    if (loadedKey.current !== key) setLoading(true);
    setError(null);
    try {
      const result = await api.get<T>(path);
      if (seq !== requestSeq.current) return; // a newer reload() has since started - this response is stale
      setData(result);
      loadedKey.current = key;
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setError(err instanceof Error ? err.message : "Failed to load");
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
    // Generic data-fetching hook: callers pass their own reactive deps array,
    // so a static literal dependency array isn't possible here by design.
    // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/use-memo
  }, [path, ...deps]);

  useEffect(() => {
    reload();
  }, [reload]);

  return { data, loading, error, reload, setData };
}
