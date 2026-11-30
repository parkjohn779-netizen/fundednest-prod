/**
 * Creates a demo trader for local development, through the real
 * registration endpoint rather than by writing to the database — so the
 * account goes through the same validation, eligibility and hashing a real
 * signup does, and a broken signup path shows up here instead of silently
 * producing an account the app cannot use.
 *
 * The generated password is appended to backend/.env (gitignored) rather
 * than printed, so it lives with the rest of the local secrets instead of
 * in a terminal scrollback.
 *
 * The database is in-memory (see dev-mongo.mjs), so re-run this after any
 * restart of that process.
 *
 *   node scripts/dev-seed-trader.mjs
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const API = process.env.DEV_API ?? 'http://localhost:4000/api';
const ENV_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');

const email = process.env.DEV_DEMO_EMAIL ?? 'demo.trader@fundednest.local';
// Mixed classes and length, because the registration schema enforces both
// and a weak generated value would fail validation rather than the signup.
const password = `Dev-${crypto.randomBytes(12).toString('base64url')}-1aA`;

const body = {
  fullName: 'Demo Trader',
  email,
  password,
  country: 'India',
};

const res = await fetch(`${API}/auth/register`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

const json = await res.json().catch(() => ({}));

if (!res.ok) {
  // A duplicate email is the expected outcome of a re-run against a
  // database that still has the account, and is not a failure.
  const message = json?.message ?? `HTTP ${res.status}`;
  if (/already|exists|duplicate/i.test(String(message))) {
    console.log(`[dev-seed-trader] ${email} already exists — leaving it alone.`);
    console.log('[dev-seed-trader] Its password is the DEV_DEMO_PASSWORD already in backend/.env.');
    process.exit(0);
  }
  console.error('[dev-seed-trader] registration failed:', message, json?.details ?? '');
  process.exit(1);
}

let env = fs.readFileSync(ENV_PATH, 'utf8');
env = env.replace(/\n?# --- demo trader[\s\S]*$/, '');
env +=
  '\n# --- demo trader (local only) ------------------------------------\n' +
  '# Created by scripts/dev-seed-trader.mjs against the in-memory database.\n' +
  `DEV_DEMO_EMAIL=${email}\n` +
  `DEV_DEMO_PASSWORD=${password}\n`;
fs.writeFileSync(ENV_PATH, env);

console.log(`[dev-seed-trader] created ${email}`);
console.log('[dev-seed-trader] credentials written to backend/.env (DEV_DEMO_EMAIL / DEV_DEMO_PASSWORD)');
console.log(`[dev-seed-trader] emailVerified: ${json?.data?.user?.isEmailVerified ?? 'unknown'}`);
