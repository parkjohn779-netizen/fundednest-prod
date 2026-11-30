import { NextFunction, Request, Response } from 'express';
import { ZodObject } from 'zod';

export function validate(schema: ZodObject) {
  return (req: Request, res: Response, next: NextFunction) => {
    const parsed = schema.parse({
      body: req.body,
      query: req.query,
      params: req.params,
    }) as { body?: Request['body']; query?: Request['query']; params?: Request['params'] };
    req.body = parsed.body ?? req.body;
    req.query = parsed.query ?? req.query;
    // Merge rather than replace: most schemas declare `params: z.object({}).optional()`
    // since they don't care about route params, but a bare z.object({}) strips
    // unknown keys by default - replacing req.params with that would silently
    // wipe out real route params like :id that Express already parsed.
    req.params = { ...req.params, ...parsed.params };
    next();
  };
}
