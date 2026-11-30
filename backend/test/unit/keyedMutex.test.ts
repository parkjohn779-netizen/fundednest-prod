import { describe, expect, it } from 'vitest';
import { withKeyedMutex } from '../../src/common/utils/keyedMutex';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('withKeyedMutex', () => {
  it('serializes calls with the same key - the second never overlaps the first', async () => {
    const events: string[] = [];

    await Promise.all([
      withKeyedMutex('a', async () => {
        events.push('first:start');
        await sleep(30);
        events.push('first:end');
      }),
      withKeyedMutex('a', async () => {
        events.push('second:start');
        await sleep(5);
        events.push('second:end');
      }),
    ]);

    expect(events).toEqual(['first:start', 'first:end', 'second:start', 'second:end']);
  });

  it('lets different keys run concurrently', async () => {
    const events: string[] = [];

    await Promise.all([
      withKeyedMutex('a', async () => {
        events.push('a:start');
        await sleep(30);
        events.push('a:end');
      }),
      withKeyedMutex('b', async () => {
        events.push('b:start');
        await sleep(5);
        events.push('b:end');
      }),
    ]);

    // `b` finishes while `a` is still sleeping - interleaving proves no
    // cross-key serialization.
    expect(events).toEqual(['a:start', 'b:start', 'b:end', 'a:end']);
  });

  it('propagates a rejection to its own caller without deadlocking the queue behind it', async () => {
    const first = withKeyedMutex('a', async () => {
      throw new Error('boom');
    });
    const second = withKeyedMutex('a', async () => 'ran');

    await expect(first).rejects.toThrow('boom');
    await expect(second).resolves.toBe('ran');
  });

  it('returns the wrapped function result', async () => {
    await expect(withKeyedMutex('a', async () => 42)).resolves.toBe(42);
  });
});
