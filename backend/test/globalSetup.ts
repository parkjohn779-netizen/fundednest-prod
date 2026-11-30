import { MongoMemoryReplSet } from 'mongodb-memory-server';

/**
 * Starts ONE in-memory MongoDB for the whole test run.
 *
 * Each of the 43 integration files used to call `MongoMemoryServer.create()`
 * in its own `beforeAll`, which starts a real `mongod` process per file.
 * With several workers in flight they competed for CPU and disk, and
 * startup intermittently overran `hookTimeout` - reporting the file as
 * FAILED with its tests skipped, a red suite with zero failing assertions.
 * Capping workers reduced it but did not remove it, because the cost is per
 * process and the processes were the problem.
 *
 * One server, and each file gets its own DATABASE on it instead (see
 * `startTestDb`). Databases are free; mongod processes are not.
 *
 * The URI reaches the workers through `process.env`, which they inherit when
 * they are spawned - this runs before any of them exist.
 */

// A single-node replica set, not a plain server: production runs on Atlas,
// which supports transactions, so the tests run the transactional paths.
let mongod: MongoMemoryReplSet | null = null;

export async function setup(): Promise<void> {
  mongod = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  process.env.TEST_MONGO_URI = mongod.getUri();
}

export async function teardown(): Promise<void> {
  if (mongod) await mongod.stop();
  mongod = null;
}
