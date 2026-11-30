import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { nanoid } from 'nanoid';
import { UAParser } from 'ua-parser-js';

/**
 * `req.ip` (not a manual X-Forwarded-For parse) - Express's own resolution
 * already respects `app.set('trust proxy', 1)` in app.ts, which trusts
 * exactly the one hop nginx adds and walks the header from the trusted
 * (right) end inward. The previous manual parse took XFF's *first* entry
 * instead, which is whatever the client itself put there - trivially
 * spoofable, and it's the sole input to the fraud engine's VPN/proxy
 * lookup and its shared-IP multi-account signal (fraudEngine.service.ts),
 * so every one of those checks could be defeated by simply sending a
 * fabricated X-Forwarded-For header.
 */
function extractIp(req: Request): string {
  return req.ip ?? req.socket.remoteAddress ?? '0.0.0.0';
}

export function requestContext(req: Request, res: Response, next: NextFunction) {
  req.requestId = nanoid(12);
  res.setHeader('X-Request-Id', req.requestId);

  req.clientIp = extractIp(req);

  const clientFingerprint = req.headers['x-device-fingerprint'];
  if (typeof clientFingerprint === 'string' && clientFingerprint.length > 0) {
    req.deviceFingerprint = clientFingerprint;
  } else {
    const ua = new UAParser(req.headers['user-agent']);
    const result = ua.getResult();
    const raw = [
      result.browser.name,
      result.browser.version,
      result.os.name,
      result.os.version,
      result.device.model,
      req.headers['accept-language'],
    ].join('|');
    req.deviceFingerprint = crypto.createHash('sha256').update(raw).digest('hex');
  }

  next();
}
