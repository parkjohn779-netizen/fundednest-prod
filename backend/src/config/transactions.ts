import mongoose from 'mongoose';
import { logger } from './logger';

// Every query inside inTransaction() joins its transaction without a session
// being passed by hand.
mongoose.set('transactionAsyncLocalStorage', true);

let support: Promise<boolean> | null = null;

/** Transactions need a replica set or sharded cluster. Atlas is one; a local single mongod is not. */
function supportsTransactions(): Promise<boolean> {
  if (!support) {
    const db = mongoose.connection.db;
    if (!db) return Promise.resolve(false);
    support = db
      .admin()
      .command({ hello: 1 })
      .then((hello) => Boolean(hello.setName) || hello.msg === 'isdbgrid')
      .catch(() => false)
      .then((supported) => {
        if (!supported) logger.warn('MongoDB does not support transactions here - multi-document writes run without them');
        return supported;
      });
  }
  return support;
}

/**
 * Runs fn as one transaction where the database allows it, so a crash or
 * error part-way leaves nothing half-written. fn may be re-run on a
 * transient conflict, so it must only write to the database: side effects
 * like socket events belong after it returns.
 */
export async function inTransaction<T>(fn: () => Promise<T>): Promise<T> {
  if (!(await supportsTransactions())) return fn();
  return mongoose.connection.transaction(fn);
}

/** For tests that switch between servers. */
export function resetTransactionSupportCache(): void {
  support = null;
}
