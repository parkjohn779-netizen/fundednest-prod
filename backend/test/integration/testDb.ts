import mongoose from 'mongoose';
import { randomUUID } from 'crypto';

/**
 * Per-file database on the shared in-memory MongoDB.
 *
 * The server itself is started once for the whole run by test/globalSetup.ts
 * and its URI arrives here through the environment. Each caller gets its own
 * database name, so files running in parallel cannot see each other's
 * documents even though they share one `mongod`.
 *
 * This replaced a `MongoMemoryServer.create()` per file - 43 mongod
 * processes, which under parallel load intermittently took longer to start
 * than `hookTimeout` allowed and failed whole files with no failing test in
 * them.
 */

let dbName: string | null = null;

export async function startTestDb(): Promise<void> {
  const uri = process.env.TEST_MONGO_URI;
  if (!uri) {
    throw new Error(
      'TEST_MONGO_URI is not set. test/globalSetup.ts should have started the shared in-memory MongoDB - ' +
        'check that vitest.config.ts still registers it as globalSetup.',
    );
  }

  dbName = `test_${randomUUID().replace(/-/g, '')}`;
  await mongoose.connect(uri, { dbName });
}

export async function stopTestDb(): Promise<void> {
  // Drop this file's own database rather than stopping the server, which is
  // shared with every other test file still running.
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
  }
  await mongoose.disconnect();
  dbName = null;
}

export async function clearTestDb(): Promise<void> {
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key].deleteMany({});
  }
}
