import { auditRepository, settingsRepository, withAuthContext } from '@ghr/db';
import type {
  AuditFilterOptionsDto,
  AuditLogEntryDto,
  ExportAuditLogsQuery,
  ListAuditLogsQuery,
  PaginatedResult,
} from '@ghr/shared';
import { assertCan, escapeCsvCell, formatHotelDateTime, getHotelDayUtcBounds } from '@ghr/shared';
import { recordAudit } from '../../audit';
import type { AuthenticatedSession, CoreDeps, RequestMeta } from '../../types';

function resolveAuditDateBounds(
  from: string | undefined,
  to: string | undefined,
  timeZone: string,
): { fromUtc?: Date; toUtc?: Date } {
  const fromUtc = from ? getHotelDayUtcBounds(from, timeZone).dayStartUtc : undefined;
  const toUtc = to ? getHotelDayUtcBounds(to, timeZone).dayEndUtc : undefined;
  return { fromUtc, toUtc };
}

export async function listAuditLogsUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  query: ListAuditLogsQuery,
): Promise<PaginatedResult<AuditLogEntryDto>> {
  assertCan(session.actor, 'audit:read');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      const timezone = settings?.timezone ?? 'America/Argentina/Buenos_Aires';
      const bounds = resolveAuditDateBounds(query.from, query.to, timezone);
      return auditRepository.list(tx, query, bounds);
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function getAuditFilterOptionsUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
): Promise<AuditFilterOptionsDto> {
  assertCan(session.actor, 'audit:read');

  return withAuthContext(deps.db, session.actor, (tx) => auditRepository.listFilterOptions(tx), {
    enforceAppRole: deps.enforceAppRole,
  });
}

export async function exportAuditLogsCsvUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  query: ExportAuditLogsQuery,
  meta: RequestMeta,
): Promise<{ filename: string; content: string }> {
  assertCan(session.actor, 'audit:read');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      const timezone = settings?.timezone ?? 'America/Argentina/Buenos_Aires';
      const bounds = resolveAuditDateBounds(query.from, query.to, timezone);
      const rows = await auditRepository.listForExport(tx, query, bounds, 5000);

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'AUDIT_LOG_EXPORTED_CSV',
        entityType: 'audit_log',
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          rowCount: rows.length,
          actionFilter: query.action ?? null,
          entityTypeFilter: query.entityType ?? null,
          from: query.from ?? null,
          to: query.to ?? null,
        },
      });

      const header = [
        'Fecha/Hora',
        'Actor',
        'Correo actor',
        'Rol',
        'Acción',
        'Entidad',
        'ID Entidad',
        'IP',
        'Request ID',
        'Metadata JSON',
      ]
        .map(escapeCsvCell)
        .join(',');

      const lines = rows.map((entry) =>
        [
          formatHotelDateTime(entry.createdAt, timezone, 'dd/MM/yyyy'),
          entry.actorName ?? 'Sistema',
          entry.actorEmail ?? '',
          entry.actorRole ?? '',
          entry.action,
          entry.entityType,
          entry.entityId ?? '',
          entry.ipAddress ?? '',
          entry.requestId,
          JSON.stringify(entry.metadata),
        ]
          .map(escapeCsvCell)
          .join(','),
      );

      const content = `\uFEFF${[header, ...lines].join('\r\n')}\r\n`;
      const suffix = query.from && query.to ? `${query.from}_a_${query.to}` : 'reciente';
      return {
        filename: `ghr-auditoria-${suffix}.csv`,
        content,
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}
