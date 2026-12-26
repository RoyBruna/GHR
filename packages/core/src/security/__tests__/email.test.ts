import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildInvitationEmail,
  buildPasswordResetEmail,
  buildShiftRequestReviewedEmail,
  escapeHtml,
} from '../../email/templates';
import { NoopEmailProvider, ResendEmailProvider } from '../email';

describe('Transactional email providers & templates', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('escapes HTML safely in email templates', () => {
    expect(escapeHtml('<script>alert("x")</script>')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;',
    );

    const invite = buildInvitationEmail({
      hotelName: 'GHR <Test>',
      fullName: 'Ana "Perez"',
      actionUrl: 'https://ghr.example.com/invite/tok123',
      expiresLabel: '48 h',
    });
    expect(invite.html).not.toContain('<script>');
    expect(invite.html).toContain('GHR &lt;Test&gt;');
    expect(invite.text).toContain('https://ghr.example.com/invite/tok123');

    const reset = buildPasswordResetEmail({
      hotelName: 'GHR Hotel',
      fullName: 'Roy',
      actionUrl: 'https://ghr.example.com/reset-password/tok456',
      expiresLabel: '1 h',
    });
    expect(reset.template).toBe('password_reset');

    const reviewed = buildShiftRequestReviewedEmail({
      hotelName: 'GHR Hotel',
      fullName: 'Lucas',
      requestTypeLabel: 'Intercambio',
      approved: false,
      reviewerName: 'Lucía',
      comment: '<img src=x onerror=alert(1)>',
    });
    expect(reviewed.html).not.toContain('<img ');
    expect(reviewed.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('returns SKIPPED_UNCONFIGURED on NoopEmailProvider', async () => {
    const provider = new NoopEmailProvider();
    expect(provider.isConfigured()).toBe(false);
    const res = await provider.send({
      to: 'test@example.com',
      subject: 'Hello',
      html: '<p>Hi</p>',
      text: 'Hi',
    });
    expect(res.status).toBe('SKIPPED_UNCONFIGURED');
  });

  it('sends via Resend API and handles errors gracefully without throwing', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'msg_123' }), { status: 200 }))
      .mockResolvedValueOnce(new Response('bad key', { status: 401 }));

    const provider = new ResendEmailProvider({
      apiKey: 're_test_key',
      from: 'GHR <no-reply@example.com>',
    });
    expect(provider.isConfigured()).toBe(true);

    const ok = await provider.send({
      to: 'staff@example.com',
      subject: 'Test',
      html: '<p>Test</p>',
      text: 'Test',
    });
    expect(ok).toEqual({
      status: 'SENT',
      provider: 'resend',
      providerMessageId: 'msg_123',
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const failed = await provider.send({
      to: 'staff@example.com',
      subject: 'Test',
      html: '<p>Test</p>',
      text: 'Test',
    });
    expect(failed.status).toBe('FAILED');
    expect(failed.errorMessage).toContain('401');
  });
});
