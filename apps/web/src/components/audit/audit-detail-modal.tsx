'use client';

import type { AuditLogEntryDto } from '@ghr/shared';
import { formatHotelDateTime } from '@ghr/shared';
import { Button, Modal, StatusBadge } from '@ghr/ui';

interface AuditDetailModalProps {
  entry: AuditLogEntryDto | null;
  timezone: string;
  onClose: () => void;
}

export function AuditDetailModal({ entry, timezone, onClose }: AuditDetailModalProps) {
  const hasDiff =
    entry &&
    typeof entry.metadata.before === 'object' &&
    entry.metadata.before !== null &&
    typeof entry.metadata.after === 'object' &&
    entry.metadata.after !== null;

  return (
    <Modal
      open={Boolean(entry)}
      title={entry ? `Evento: ${entry.action}` : 'Detalle de auditoría'}
      description={
        entry
          ? `${entry.entityType} · ${formatHotelDateTime(entry.createdAt, timezone)}`
          : undefined
      }
      onClose={onClose}
      maxWidthClassName="max-w-2xl"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Cerrar
        </Button>
      }
    >
      {entry && (
        <div className="space-y-4 text-[12px]">
          <div className="grid grid-cols-1 gap-3 rounded-[4px] border border-[#DEE2E6] bg-[#F8F9FA] p-3 sm:grid-cols-2">
            <div>
              <p className="text-[10px] font-semibold uppercase text-[#6B7280]">Actor</p>
              <p className="mt-0.5 font-medium text-[#111827]">
                {entry.actorName ?? 'Sistema'}
                {entry.actorEmail ? ` (${entry.actorEmail})` : ''}
              </p>
              {entry.actorRole && (
                <div className="mt-1">
                  <StatusBadge tone="neutral">{entry.actorRole}</StatusBadge>
                </div>
              )}
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase text-[#6B7280]">Trazabilidad</p>
              <p className="mt-0.5 font-mono text-[11px] text-[#374151]">
                IP: {entry.ipAddress ?? '—'}
              </p>
              <p className="font-mono text-[11px] text-[#374151]">Request ID: {entry.requestId}</p>
              {entry.entityId && (
                <p className="font-mono text-[11px] text-[#374151]">Entity ID: {entry.entityId}</p>
              )}
            </div>
          </div>

          {hasDiff && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2]/50 p-3">
                <p className="mb-1 text-[10px] font-semibold uppercase text-[#991B1B]">Antes</p>
                <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-[11px] text-[#111827]">
                  {JSON.stringify(entry.metadata.before, null, 2)}
                </pre>
              </div>
              <div className="rounded-[4px] border border-[#BBF7D0] bg-[#F0FDF4]/50 p-3">
                <p className="mb-1 text-[10px] font-semibold uppercase text-[#166534]">Después</p>
                <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-[11px] text-[#111827]">
                  {JSON.stringify(entry.metadata.after, null, 2)}
                </pre>
              </div>
            </div>
          )}

          <div className="rounded-[4px] border border-[#DEE2E6] bg-white p-3">
            <p className="mb-1 text-[10px] font-semibold uppercase text-[#6B7280]">
              Metadata completa (JSON inmutable)
            </p>
            <pre className="max-h-72 overflow-auto rounded-[2px] bg-[#F8F9FA] p-2.5 font-mono text-[11px] text-[#111827]">
              {JSON.stringify(entry.metadata, null, 2)}
            </pre>
          </div>

          {entry.userAgent && (
            <p className="font-mono text-[10px] text-[#6B7280]">User-Agent: {entry.userAgent}</p>
          )}
        </div>
      )}
    </Modal>
  );
}
