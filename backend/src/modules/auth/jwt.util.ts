import jwt, { SignOptions } from 'jsonwebtoken';
import { env } from '../../config/env';
import { AuthPayload } from '../../common/types/express';

type TokenPayload = Omit<AuthPayload, 'iat' | 'exp'>;

export function signAccessToken(payload: TokenPayload): string {
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN,
  } as SignOptions);
}

export function signRefreshToken(payload: TokenPayload): string {
  return jwt.sign(payload, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_EXPIRES_IN,
  } as SignOptions);
}

/**
 * A 2FA challenge token (twoFactor.service.ts's issueChallengeToken) is
 * signed with this exact same secret - a bare jwt.verify() + type-cast
 * here previously accepted it as a fully authenticated access token
 * without ever checking a password's second factor, since nothing
 * compared the decoded payload's actual shape against what
 * signAccessToken always produces (sub/role/email/tokenVersion, never
 * `purpose`). Requiring every field here is what closes that: a
 * challenge token has no role/email/tokenVersion and is rejected.
 */
function isAccessTokenPayload(payload: unknown): payload is AuthPayload {
  if (typeof payload !== 'object' || payload === null) return false;
  const p = payload as Record<string, unknown>;
  return typeof p.sub === 'string' && typeof p.role === 'string' && typeof p.email === 'string' && typeof p.tokenVersion === 'number';
}

export function verifyAccessToken(token: string): AuthPayload {
  const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] });
  if (!isAccessTokenPayload(payload)) throw new Error('Token is not a valid access token');
  return payload;
}

export function verifyRefreshToken(token: string): AuthPayload {
  return jwt.verify(token, env.JWT_REFRESH_SECRET, { algorithms: ['HS256'] }) as AuthPayload;
}
