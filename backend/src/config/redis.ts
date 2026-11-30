import IORedis, { Redis } from 'ioredis';
import { env } from './env';
import { logger } from './logger';

let connection: Redis | null = null;

// Plain connection options (rather than a shared ioredis instance) so
// BullMQ - which bundles its own ioredis - can construct a compatible
// client internally instead of colliding on ioredis's own type identity.
export const redisConnectionOptions = {
  host: env.REDIS_HOST,
  port: env.REDIS_PORT,
  password: env.REDIS_PASSWORD || undefined,
  maxRetriesPerRequest: null as null,
};

export function getRedisConnection(): Redis {
  if (!connection) {
    connection = new IORedis(redisConnectionOptions);

    connection.on('connect', () => logger.info('Redis connected'));
    connection.on('error', (err) => logger.error({ err }, 'Redis connection error'));
  }

  return connection;
}
