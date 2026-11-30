import { z } from 'zod';

// An untouched optional field from a form submits "" rather than omitting
// the key entirely - treat empty string the same as absent so an optional
// field with a min-length check doesn't reject the very thing that makes it
// optional.
const optionalTrimmedString = (max: number, min = 0) =>
  z
    .string()
    .max(max)
    .optional()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .refine((v) => v === undefined || v.length >= min, { message: `Must be at least ${min} characters` });

export const registerSchema = z.object({
  body: z.object({
    fullName: z.string().min(2).max(120),
    email: z.string().email(),
    password: z.string().min(8).max(72),
    mobile: optionalTrimmedString(20, 6),
    country: optionalTrimmedString(80),
    referralCode: optionalTrimmedString(20),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const loginSchema = z.object({
  body: z.object({
    email: z.string().email(),
    password: z.string().min(1),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const refreshSchema = z.object({
  body: z.object({
    refreshToken: z.string().min(10),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const changePasswordSchema = z.object({
  body: z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(8).max(72),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const forcedPasswordResetSchema = z.object({
  body: z.object({
    newPassword: z.string().min(8).max(72),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const forgotPasswordSchema = z.object({
  body: z.object({
    email: z.string().email(),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const verifyEmailSchema = z.object({
  body: z.object({ token: z.string().min(10).max(200) }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const resetPasswordSchema = z.object({
  body: z.object({
    token: z.string().min(10),
    newPassword: z.string().min(8).max(72),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const loginTwoFactorSchema = z.object({
  body: z.object({
    challengeToken: z.string().min(10),
    code: z.string().min(6).max(12),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const twoFactorConfirmSchema = z.object({
  body: z.object({
    token: z.string().min(6).max(6),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});

export const twoFactorDisableSchema = z.object({
  body: z.object({
    password: z.string().min(1),
    token: z.string().min(6).max(12),
  }),
  query: z.object({}).optional(),
  params: z.object({}).optional(),
});
