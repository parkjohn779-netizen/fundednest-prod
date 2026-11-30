/**
 * A local MongoDB for development, without Docker or a system install.
 *
 * The test suite already depends on mongodb-memory-server, so the binary is
 * present; this runs one instance on a FIXED port and holds it open, so
 * backend/.env can point at a stable URI instead of a per-run random one.
 *
 * Data lives in memory and is gone when this process exits. That is the
 * right trade for local work — a clean database every run — but it does
 * mean any seeded account has to be re-seeded after a restart.
 *
 *   node scripts/dev-mongo.mjs
 */
import { MongoMemoryServer } from 'mongodb-memory-server';

const PORT = Number(process.env.DEV_MONGO_PORT ?? 27017);
const DB = process.env.DEV_MONGO_DB ?? 'fundednest';

const mongod = await MongoMemoryServer.create({
  instance: { port: PORT, dbName: DB },
});

console.log(`[dev-mongo] listening on ${mongod.getUri(DB)}`);

async function shutdown(signal) {
  console.log(`[dev-mongo] ${signal} — stopping`);
  await mongod.stop();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

// Hold the process open; the server runs until it is signalled.
setInterval(() => {}, 1 << 30);
