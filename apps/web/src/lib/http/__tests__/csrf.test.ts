import { createCsrfToken } from '@ghr/core';
import { ERROR_CODES } from '@ghr/shared';
import { NextRequest } from 'next/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { assertValidCsrfToken, assertValidOrigin } from '../csrf';

describe('Web CSRF & Origin protection', () => {
  const secret = 'unit_test_csrf_secret_at_least_32_bytes_long';
  const sessionId = '01950000-0000-7000-8000-000000000099';

  beforeAll(() => {
    process.env.APP_ORIGIN = 'http://localhost:3000';
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/test';
    process.env.AUTH_CSRF_SECRET = secret;
  });

  it('allows GET requests without Origin or CSRF headers', () => {
    const req = new NextRequest('http://localhost:3000/api/v1/users', { method: 'GET' });
    expect(() => assertValidCsrfToken(req, sessionId)).not.toThrow();
  });

  it('rejects mutating requests with missing or mismatched Origin', () => {
    const missingOrigin = new NextRequest('http://localhost:3000/api/v1/users', { method: 'POST' });
    expect(() => assertValidOrigin(missingOrigin)).toThrow();

    const evilOrigin = new NextRequest('http://localhost:3000/api/v1/users', {
      method: 'POST',
      headers: { origin: 'https://attacker.example' },
    });
    expect(() => assertValidOrigin(evilOrigin)).toThrow();
  });

  it('rejects mutating requests without valid X-CSRF-Token and accepts valid HMAC token', () => {
    const missingToken = new NextRequest('http://localhost:3000/api/v1/users', {
      method: 'POST',
      headers: { origin: 'http://localhost:3000' },
    });
    try {
      assertValidCsrfToken(missingToken, sessionId);
      expect.unreachable('should have rejected missing token');
    } catch (error) {
      expect(error).toMatchObject({ code: ERROR_CODES.CSRF_INVALID, statusCode: 403 });
    }

    const validToken = createCsrfToken(sessionId, secret);
    const validReq = new NextRequest('http://localhost:3000/api/v1/users', {
      method: 'POST',
      headers: {
        origin: 'http://localhost:3000',
        'x-csrf-token': validToken,
      },
    });
    expect(() => assertValidCsrfToken(validReq, sessionId)).not.toThrow();
  });
});
