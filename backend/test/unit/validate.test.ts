import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { Request, Response } from 'express';
import { validate } from '../../src/common/middleware/validate';

function fakeReq(overrides: Partial<Request>): Request {
  return { body: {}, query: {}, params: {}, ...overrides } as Request;
}

describe('validate middleware', () => {
  it('does not strip route params that the schema does not declare', () => {
    // The common shape used across the app: a schema that only cares about
    // the body, with an empty params object because the route param isn't
    // part of what's being validated.
    const schema = z.object({
      body: z.object({ decision: z.enum(['approved', 'rejected']) }),
      query: z.object({}).optional(),
      params: z.object({}).optional(),
    });

    const req = fakeReq({ body: { decision: 'approved' }, params: { id: 'abc123' } });
    const next = vi.fn();

    validate(schema)(req, {} as Response, next);

    expect(req.params).toEqual({ id: 'abc123' });
    expect(next).toHaveBeenCalledOnce();
  });

  it('still applies validated/coerced values for params the schema does declare', () => {
    const schema = z.object({
      body: z.object({}).optional(),
      query: z.object({}).optional(),
      params: z.object({ positionId: z.string().min(1) }),
    });

    const req = fakeReq({ params: { positionId: 'pos_1', extra: 'kept' } });
    const next = vi.fn();

    validate(schema)(req, {} as Response, next);

    expect(req.params).toEqual({ positionId: 'pos_1', extra: 'kept' });
  });
});
