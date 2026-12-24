import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { middleware } from '@/middleware';
import { createApiHandler } from '../api-handler';

describe('HTTP security headers & scrubbed error responses', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('sets mandatory baseline security headers in development mode', () => {
    vi.stubEnv('NODE_ENV', 'development');
    const req = new NextRequest('http://localhost:3000/login', { method: 'GET' });
    const res = middleware(req);

    expect(res.headers.get('x-request-id')).toBeTruthy();
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
    expect(res.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('Permissions-Policy')).toBe(
      'camera=(), microphone=(), geolocation=(), payment=()',
    );

    const csp = res.headers.get('Content-Security-Policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(res.headers.get('Strict-Transport-Security')).toBeNull();
  });

  it('adds HSTS and nonce-based strict-dynamic CSP without unsafe-eval in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const req = new NextRequest('https://ghr.example.com/dashboard', { method: 'GET' });
    const res = middleware(req);

    expect(res.headers.get('Strict-Transport-Security')).toBe(
      'max-age=63072000; includeSubDomains; preload',
    );
    const csp = res.headers.get('Content-Security-Policy') ?? '';
    expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it('returns scrubbed 500 responses with no-store and zero leaked stack traces or secrets', async () => {
    const handler = createApiHandler({ auth: 'none' }, () => {
      throw new Error('postgresql://user:secret@host/db internal crash');
    });

    const req = new NextRequest('http://localhost:3000/api/v1/test-crash', { method: 'GET' });
    const res = await handler(req, { params: Promise.resolve({}) });

    expect(res.status).toBe(500);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('x-request-id')).toBeTruthy();

    const rawBody = await res.text();
    expect(rawBody).not.toContain('postgresql://');
    expect(rawBody).not.toContain('secret');
    expect(rawBody).not.toContain('stack');
    expect(rawBody).not.toContain('internal crash');

    const json = JSON.parse(rawBody) as { error: { code: string; requestId: string } };
    expect(json.error.code).toBe('INTERNAL_ERROR');
    expect(json.error.requestId).toBe(res.headers.get('x-request-id'));
  });
});
