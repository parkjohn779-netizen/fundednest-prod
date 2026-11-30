import { z } from 'zod';
import { Types } from 'mongoose';

/** A route param that must be a well-formed Mongo ObjectId - use for any `:id`-shaped param in a schema's `params` object. */
export const objectIdParam = z.string().refine((v) => Types.ObjectId.isValid(v), { message: 'Invalid id' });
