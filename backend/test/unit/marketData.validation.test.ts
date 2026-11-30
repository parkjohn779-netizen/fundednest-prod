import { describe, expect, it, vi } from 'vitest';
import { Request, Response } from 'express';
import { ZodError } from 'zod';
import { validate } from '../../src/common/middleware/validate';
import { getCandlesSchema } from '../../src/modules/market-data/marketData.validation';

function fakeReq(overrides: Partial<Request>): Request {
  return { body: {}, query: {}, params: {}, ...overrides } as Request;
}

describe('getCandlesSchema', () => {
  it('coerces valid limit/to/resolution query values to numbers', () => {
    const req = fakeReq({ params: { symbol: 'EURUSD' }, query: { limit: '500', to: '1700000000', resolution: '60' } });
    const next = vi.fn();

    validate(getCandlesSchema)(req, {} as Response, next);

    expect(req.query.limit).toBe(500);
    expect(req.query.to).toBe(1700000000);
    expect(req.query.resolution).toBe('60');
    expect(next).toHaveBeenCalledOnce();
  });

  it('leaves limit/to/resolution undefined when omitted, matching today\'s default-using happy path', () => {
    const req = fakeReq({ params: { symbol: 'EURUSD' }, query: {} });
    const next = vi.fn();

    validate(getCandlesSchema)(req, {} as Response, next);

    expect(req.query.limit).toBeUndefined();
    expect(req.query.to).toBeUndefined();
    expect(req.query.resolution).toBeUndefined();
    expect(next).toHaveBeenCalledOnce();
  });

  it('rejects a non-numeric limit - this is the direct regression test for the bug where Array.prototype.slice(-NaN) silently returned the entire stored series', () => {
    const req = fakeReq({ params: { symbol: 'EURUSD' }, query: { limit: 'abc' } });

    expect(() => validate(getCandlesSchema)(req, {} as Response, vi.fn())).toThrow(ZodError);
  });

  it('rejects a limit over the 5000 cap', () => {
    const req = fakeReq({ params: { symbol: 'EURUSD' }, query: { limit: '99999' } });

    expect(() => validate(getCandlesSchema)(req, {} as Response, vi.fn())).toThrow(ZodError);
  });

  it('rejects a non-positive to', () => {
    const req = fakeReq({ params: { symbol: 'EURUSD' }, query: { to: '-5' } });

    expect(() => validate(getCandlesSchema)(req, {} as Response, vi.fn())).toThrow(ZodError);
  });

  it('rejects a missing symbol param', () => {
    const req = fakeReq({ params: {}, query: {} });

    expect(() => validate(getCandlesSchema)(req, {} as Response, vi.fn())).toThrow(ZodError);
  });
});
