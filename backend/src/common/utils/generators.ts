import crypto from 'crypto';
import { customAlphabet } from 'nanoid';

const numeric = customAlphabet('0123456789', 8);
const alphaNumUpper = customAlphabet('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 10);

export function generateAccountNumber(prefix = 'FN'): string {
  return `${prefix}-${numeric()}`;
}

export function generateTradingLogin(): string {
  return `TRD${numeric()}`;
}

export function generateSecurePassword(length = 14): string {
  const raw = crypto.randomBytes(length).toString('base64').replace(/[+/=]/g, '');
  return `${raw.slice(0, length - 4)}Aa1!`;
}

export function generateApiKey(): string {
  return `fb_${alphaNumUpper()}${alphaNumUpper()}`;
}

export function generateReferenceId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${crypto.randomBytes(4).toString('hex')}`.toUpperCase();
}

export function generateReferralCode(): string {
  return alphaNumUpper();
}

export function generateCertificateId(): string {
  return `FN-CERT-${alphaNumUpper()}`;
}

/** Certificates verify without a login, so a short numeric id would let anyone walk through every one. */
function unguessableSuffix(): string {
  return crypto.randomBytes(6).toString('hex').toUpperCase();
}

export function generatePhaseClearanceCertificateId(): string {
  return `FN-PC-${new Date().getFullYear()}-${unguessableSuffix()}`;
}

export function generatePayoutCertificateId(): string {
  return `FN-PAY-${new Date().getFullYear()}-${unguessableSuffix()}`;
}
