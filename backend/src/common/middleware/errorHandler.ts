import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { Error as MongooseError } from 'mongoose';
import { AppError } from '../errors/AppError';
import { logger } from '../../config/logger';

export function notFoundHandler(req: Request, _res: Response, next: NextFunction) {
  next(AppError.notFound(`Route ${req.method} ${req.originalUrl} not found`));
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(422).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Validation failed',
      details: err.flatten(),
    });
  }

  // A schema-level rejection (e.g. an enum field fed a value that isn't one
  // of its allowed options) previously fell all the way through to the
  // generic 500 below - a bare "Something went wrong" with no indication
  // of which field or why, for what's actually a client-fixable input
  // problem, not a server fault. This surfaces the same per-field detail
  // Zod's branch above already gives.
  if (err instanceof MongooseError.ValidationError) {
    logger.warn({ err: err.errors, path: req.originalUrl }, 'Mongoose validation error');
    return res.status(422).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Validation failed',
      details: Object.fromEntries(Object.entries(err.errors).map(([field, e]) => [field, e.message])),
    });
  }

  // A malformed id in a route param (e.g. GET /pricing/plans/not-an-id)
  // reaches a findById/findOne({_id}) call and throws this, not a
  // ValidationError - previously it fell through to the generic 500 below,
  // logged as an "Unhandled error" on every single malformed request (cheap,
  // sustained noise for anyone hitting a public route with garbage ids) and
  // returned an opaque "Something went wrong" instead of a clean 400 for
  // what's actually just a client-supplied bad id.
  if (err instanceof MongooseError.CastError && err.kind === 'ObjectId') {
    return res.status(400).json({
      success: false,
      code: 'INVALID_ID',
      message: `Invalid id: ${err.value}`,
    });
  }

  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      logger.error({ err, path: req.originalUrl }, err.message);
    }
    return res.status(err.statusCode).json({
      success: false,
      code: err.code,
      message: err.message,
      details: err.details,
    });
  }

  logger.error({ err, path: req.originalUrl }, 'Unhandled error');
  return res.status(500).json({
    success: false,
    code: 'INTERNAL_ERROR',
    message: 'Something went wrong',
  });
}
