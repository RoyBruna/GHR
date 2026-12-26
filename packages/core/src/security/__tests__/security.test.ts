import { describe, expect, it } from 'vitest';
import {
  createCsrfToken,
  hashPassword,
  MemoryRateLimiter,
  verifyCsrfToken,
  verifyPassword,
} from '../../index';

describe('Core security primitives', () => {
  it('hashes and verifies passwords with Argon2id', async () => {
    const encoded = await hashPassword('TurnoNocturno!2026#');
    expect(encoded.startsWith('$argon2id$')).toBe(true);
    await expect(verifyPassword(encoded, 'TurnoNocturno!2026#')).resolves.toBe(true);
    await expect(verifyPassword(encoded, 'OtraPassword!2026#')).resolves.toBe(false);
  });

  it('signs and validates CSRF tokens bound to a specific sessionId', () => {
    const secret = 'test_secret_at_least_32_bytes_long_123456';
    const sessionA = '01950000-0000-7000-8000-000000000001';
    const sessionB = '01950000-0000-7000-8000-000000000002';

    const token = createCsrfToken(sessionA, secret);
    expect(verifyCsrfToken(token, sessionA, secret)).toBe(true);
    expect(verifyCsrfToken(token, sessionB, secret)).toBe(false);
    expect(verifyCsrfToken(`${token}tampered`, sessionA, secret)).toBe(false);
    expect(verifyCsrfToken(token, sessionA, 'different_secret_32_bytes_minimum_xx')).toBe(false);
  });

  it('enforces sliding/window limits in MemoryRateLimiter', async () => {
    const limiter = new MemoryRateLimiter();
    expect((await limiter.consume('k1', 2, 60)).allowed).toBe(true);
    expect((await limiter.consume('k1', 2, 60)).allowed).toBe(true);
    const third = await limiter.consume('k1', 2, 60);
    expect(third.allowed).toBe(false);
    expect(third.remaining).toBe(0);
    expect(third.retryAfterSeconds).toBeGreaterThan(0);
  });
});
