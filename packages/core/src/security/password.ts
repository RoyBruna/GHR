import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { hash as argon2Hash, verify as argon2Verify } from '@node-rs/argon2';

const scryptAsync = promisify(scrypt);

// @node-rs/argon2 defaults to Argon2id (OWASP baseline parameters below).
const ARGON2_OPTIONS = {
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 1,
  outputLen: 32,
} as const;

let cachedDummyHash: string | null = null;

async function hashWithScrypt(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  return `scrypt$16384$8$1$${salt}$${derived.toString('hex')}`;
}

async function verifyWithScrypt(encoded: string, password: string): Promise<boolean> {
  const parts = encoded.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    return false;
  }
  const salt = parts[4];
  const expectedHex = parts[5];
  if (!salt || !expectedHex) {
    return false;
  }
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(derived, expected);
}

export async function hashPassword(password: string): Promise<string> {
  try {
    return await argon2Hash(password, ARGON2_OPTIONS);
  } catch {
    return hashWithScrypt(password);
  }
}

export async function verifyPassword(encodedHash: string, password: string): Promise<boolean> {
  if (encodedHash.startsWith('scrypt$')) {
    return verifyWithScrypt(encodedHash, password);
  }
  try {
    return await argon2Verify(encodedHash, password);
  } catch {
    return false;
  }
}

// Executed when an email is not found so response latency matches a real Argon2id verification.
export async function verifyDummyPassword(password: string): Promise<void> {
  cachedDummyHash ??= await hashPassword('Ghr-Dummy-Anti-Timing-Check!2026');
  await verifyPassword(cachedDummyHash, password);
}
