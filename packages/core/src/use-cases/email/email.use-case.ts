import { emailDeliveriesRepository, withAuthContext, withSystemContext } from '@ghr/db';
import type { EmailDeliveryDto, EmailStatusDto, SendTestEmailInput } from '@ghr/shared';
import { AppError, assertCan, ERROR_CODES } from '@ghr/shared';
import { recordAudit } from '../../audit';
import { buildTestEmail, type RenderedEmailTemplate } from '../../email/templates';
import { NoopEmailProvider } from '../../security/email';
import { assertRateLimit } from '../../security/rate-limiter';
import type { AuthenticatedSession, CoreDeps, RequestMeta } from '../../types';

export async function dispatchTrackedEmail(
  deps: CoreDeps,
  params: {
    to: string;
    rendered: RenderedEmailTemplate;
    entityType?: string | null;
    entityId?: string | null;
  },
): Promise<EmailDeliveryDto | null> {
  const provider = deps.email ?? new NoopEmailProvider();
  try {
    const result = await provider.send({
      to: params.to,
      subject: params.rendered.subject,
      html: params.rendered.html,
      text: params.rendered.text,
    });

    return await withSystemContext(
      deps.db,
      (tx) =>
        emailDeliveriesRepository.create(tx, {
          recipientEmail: params.to,
          template: params.rendered.template,
          subject: params.rendered.subject,
          status: result.status,
          provider: result.provider,
          providerMessageId: result.providerMessageId ?? null,
          errorMessage: result.errorMessage ?? null,
          entityType: params.entityType ?? null,
          entityId: params.entityId ?? null,
        }),
      { enforceAppRole: deps.enforceAppRole },
    );
  } catch {
    return null;
  }
}

export async function getEmailStatusUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
): Promise<EmailStatusDto> {
  assertCan(session.actor, 'email:manage');
  const provider = deps.email ?? new NoopEmailProvider();
  const recentDeliveries = await withAuthContext(
    deps.db,
    session.actor,
    (tx) => emailDeliveriesRepository.listRecent(tx, 25),
    { enforceAppRole: deps.enforceAppRole },
  );

  return {
    configured: provider.isConfigured(),
    provider: provider.name,
    sender: provider.getSender(),
    recentDeliveries,
  };
}

export async function sendTestEmailUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  input: SendTestEmailInput,
  hotelName: string,
  meta: RequestMeta,
): Promise<EmailDeliveryDto> {
  assertCan(session.actor, 'email:manage');
  await assertRateLimit(deps.rateLimiter, `email:test:${session.actor.userId}`, 5, 900);

  const provider = deps.email ?? new NoopEmailProvider();
  if (!provider.isConfigured()) {
    throw new AppError(
      ERROR_CODES.BUSINESS_RULE_VIOLATION,
      'El proveedor de email no está configurado. Definí RESEND_API_KEY y EMAIL_FROM en el entorno.',
    );
  }

  const delivery = await dispatchTrackedEmail(deps, {
    to: input.recipientEmail,
    rendered: buildTestEmail(hotelName),
    entityType: 'email_test',
    entityId: session.actor.userId,
  });

  if (!delivery) {
    throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'No se pudo registrar la prueba de email.');
  }

  await withAuthContext(
    deps.db,
    session.actor,
    (tx) =>
      recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'EMAIL_TEST_SENT',
        entityType: 'email_delivery',
        entityId: delivery.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { recipientEmail: input.recipientEmail, status: delivery.status },
      }),
    { enforceAppRole: deps.enforceAppRole },
  );

  return delivery;
}
