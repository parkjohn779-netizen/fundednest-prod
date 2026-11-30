import crypto from 'crypto';
import { env } from '../../config/env';

const PREFIX = 'enc:v1:';

function key(): Buffer | null {
  if (!env.FIELD_ENCRYPTION_KEY) return null;
  const decoded = Buffer.from(env.FIELD_ENCRYPTION_KEY, 'base64');
  if (decoded.length !== 32) throw new Error('FIELD_ENCRYPTION_KEY must be 32 bytes, base64 encoded');
  return decoded;
}

/** Returns the value unchanged when no key is configured, so encryption can be switched on by setting the key. */
export function encryptField(plain: string): string {
  const k = key();
  if (!k) return plain;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', k, iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return PREFIX + [iv, cipher.getAuthTag(), data].map((part) => part.toString('base64')).join(':');
}

/** Values stored before encryption was turned on have no prefix and pass straight through. */
export function decryptField(stored: string): string {
  if (!stored.startsWith(PREFIX)) return stored;
  const k = key();
  if (!k) throw new Error('FIELD_ENCRYPTION_KEY is required to read an encrypted field');
  const [iv, tag, data] = stored.slice(PREFIX.length).split(':').map((part) => Buffer.from(part, 'base64'));
  const decipher = crypto.createDecipheriv('aes-256-gcm', k, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}
