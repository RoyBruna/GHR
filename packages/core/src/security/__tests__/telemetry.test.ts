import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseSentryDsn, reportServerException, scrubTelemetryPayload } from '../telemetry';

describe('Telemetry PII scrubbing & Sentry envelope delivery', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('parses valid Sentry DSNs with optional path prefixes and rejects invalid values', () => {
    expect(parseSentryDsn('')).toBeNull();
    expect(parseSentryDsn('not-a-url')).toBeNull();
    expect(parseSentryDsn('ftp://key@sentry.example/123')).toBeNull();
    expect(parseSentryDsn('https://key@sentry.example/notnumeric')).toBeNull();

    expect(parseSentryDsn('https://pubKey123@o456.ingest.sentry.io/789')).toEqual({
      endpoint: 'https://o456.ingest.sentry.io/api/789/envelope/',
      publicKey: 'pubKey123',
    });

    expect(parseSentryDsn('https://pubKey123@sentry.internal/sub/42')).toEqual({
      endpoint: 'https://sentry.internal/sub/api/42/envelope/',
      publicKey: 'pubKey123',
    });
  });

  it('recursively redacts sensitive keys, circular refs, and inline credentials', () => {
    const payload: Record<string, unknown> = {
      action: 'AUTH_LOGIN',
      password: 'plain-password',
      nested: {
        authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.secret.sig',
        guestEmail: 'guest@example.com',
        passportNumber: 'ARG123456',
        sessionToken: 'opaque-token',
        safeCount: 3,
      },
      message:
        'Failed connecting to postgresql://user:pass@ep-demo.neon.tech/neondb with npg_1234567890 and Bearer abc.def.ghi',
    };
    payload.self = payload;

    const scrubbed = scrubTelemetryPayload(payload) as Record<string, unknown>;
    expect(scrubbed.action).toBe('AUTH_LOGIN');
    expect(scrubbed.password).toBe('[REDACTED]');
    expect(scrubbed.self).toBe('[CIRCULAR]');
    expect(scrubbed.nested).toEqual({
      authorization: '[REDACTED]',
      guestEmail: '[REDACTED]',
      passportNumber: '[REDACTED]',
      sessionToken: '[REDACTED]',
      safeCount: 3,
    });
    expect(String(scrubbed.message)).not.toContain('postgresql://');
    expect(String(scrubbed.message)).not.toContain('npg_');
    expect(String(scrubbed.message)).not.toContain('Bearer ');
  });

  it('acts as a zero-network no-op when DSN is unset or invalid', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    await reportServerException(new Error('boom'), {
      requestId: 'req-1',
      path: '/api/v1/health',
    });
    await reportServerException(new Error('boom'), {
      requestId: 'req-2',
      path: '/api/v1/health',
      dsn: 'invalid-dsn',
    });

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('sends a scrubbed Sentry envelope and swallows network errors gracefully', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 200 }));

    await reportServerException(new Error('Crash on postgresql://admin:secret@db.internal/app'), {
      requestId: 'req-123',
      path: '/api/v1/dashboard/summary',
      method: 'GET',
      statusCode: 500,
      dsn: 'https://testkey@sentry.example.com/99',
      environment: 'production',
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe('https://sentry.example.com/api/99/envelope/');
    const bodyText = typeof init?.body === 'string' ? init.body : '';
    expect(bodyText).not.toContain('postgresql://');
    expect(bodyText).not.toContain('secret');
    expect(bodyText).toContain('[REDACTED]');
    expect(bodyText).toContain('req-123');

    fetchSpy.mockRejectedValueOnce(new Error('network down'));
    await expect(
      reportServerException(new Error('second error'), {
        requestId: 'req-456',
        path: '/api/v1/roster',
        dsn: 'https://testkey@sentry.example.com/99',
      }),
    ).resolves.toBeUndefined();
  });
});
