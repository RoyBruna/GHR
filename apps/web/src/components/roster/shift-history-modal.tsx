'use client';

import type { ShiftChangeType, ShiftDto, ShiftHistoryDto } from '@ghr/shared';
import { formatHotelDateTime, formatShiftLocalTimes } from '@ghr/shared';
import { Modal, StatusBadge } from '@ghr/ui';
import { useEffect, useState } from 'react';
import { apiRequest, ClientApiError } from '@/lib/http/client-api';

interface ShiftHistoryModalProps {
  shift: ShiftDto | null;
  timezone: string;
  onClose: () => void;
}

const CHANGE_BADGE: Record<
  ShiftChangeType,
  { label: string; tone: 'success' | 'info' | 'warning' | 'danger' | 'neutral' }
> = {
  CREATED: { label: 'Creado', tone: 'success' },
  UPDATED: { label: 'Modificado', tone: 'info' },
  REASSIGNED: { label: 'Reasignado', tone: 'warning' },
  STATUS_CHANGED: { label: 'Estado', tone: 'neutral' },
  DELETED: { label: 'Eliminado', tone: 'danger' },
};

export function ShiftHistoryModal({ shift, timezone, onClose }: ShiftHistoryModalProps) {
  const [entries, setEntries] = useState<ShiftHistoryDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!shift) return;
    setLoading(true);
    setError(null);
    void apiRequest<{ history: ShiftHistoryDto[] }>(`/api/v1/roster/shifts/${shift.id}/history`)
      .then((res) => setEntries(res.history))
      .catch((err: unknown) => {
        setError(
          err instanceof ClientApiError ? err.message : 'No se pudo cargar el historial del turno.',
        );
      })
      .finally(() => setLoading(false));
  }, [shift]);

  return (
    <Modal
      open={Boolean(shift)}
      onClose={onClose}
      title="Historial inmutable del turno"
      description={
        shift ? `${shift.employeeName} · ${shift.areaName} · Jornada ${shift.workDate}` : undefined
      }
      maxWidthClassName="max-w-2xl"
    >
      {loading ? (
        <p className="py-6 text-center text-[13px] text-[#6B7280]">Cargando historial...</p>
      ) : error ? (
        <div
          role="alert"
          className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] p-3 text-[12px] text-[#991B1B]"
        >
          {error}
        </div>
      ) : entries.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-[#6B7280]">
          Sin registros históricos para este turno.
        </p>
      ) : (
        <ol className="divide-y divide-[#E9ECEF] rounded-[4px] border border-[#DEE2E6]">
          {entries.map((entry) => {
            const badge = CHANGE_BADGE[entry.changeType];
            const times = formatShiftLocalTimes(
              entry.snapshot.startsAt,
              entry.snapshot.endsAt,
              timezone,
            );
            return (
              <li key={entry.id} className="space-y-1.5 p-3 text-[12px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-[#111827]">
                      v{entry.shiftVersion}
                    </span>
                    <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
                    <span className="text-[#4B5563]">
                      por <strong>{entry.changedByName ?? 'Sistema'}</strong>
                    </span>
                  </div>
                  <span className="font-mono tabular-nums text-[#6B7280]">
                    {formatHotelDateTime(entry.changedAt, timezone, 'dd/MM/yyyy')}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-1 text-[#374151] sm:grid-cols-2">
                  <span>
                    Empleado: <strong>{entry.snapshot.employeeName}</strong>
                  </span>
                  <span>
                    Área: <strong>{entry.snapshot.areaName}</strong>
                  </span>
                  <span className="font-mono tabular-nums">
                    Jornada: {entry.snapshot.workDate} · {times.startTime}–{times.endTime}
                    {times.crossesMidnight ? ' (+1d)' : ''}
                  </span>
                  <span>Estado: {entry.snapshot.status}</span>
                </div>

                {entry.reason && (
                  <p className="text-[#4B5563]">
                    Motivo: <span className="italic">{entry.reason}</span>
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </Modal>
  );
}
