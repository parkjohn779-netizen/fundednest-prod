/**
 * In-process, per-key critical section: calls with the same key run
 * strictly one after another; different keys run concurrently. Used to
 * close check-then-act windows that would otherwise need a distributed
 * lock (e.g. two concurrent placeOrder calls for the same account both
 * passing the free-margin check before either commits, or two concurrent
 * payout requests both passing the single-open-request check).
 *
 * Scope caveat, on purpose: this only serializes within ONE process. The
 * production deployment runs a single backend replica (docker-stack's
 * start-first rolling update briefly overlaps two during a deploy), so
 * this covers the realistic threat - a double-click, two tabs, a retried
 * request - without taking on distributed-locking complexity. The paths
 * using it also keep their own DB-level guards (unique indexes, CAS
 * status filters, re-checks at the final money gate) as the backstop for
 * the brief multi-instance window.
 */
const tails = new Map<string, Promise<void>>();

export async function withKeyedMutex<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = tails.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  tails.set(key, current);

  // `prev` never rejects: each link in the chain is a bare gate promise
  // resolved in the finally below, regardless of whether fn threw.
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (tails.get(key) === current) tails.delete(key);
  }
}
