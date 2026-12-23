'use client';

import type { RosterConflict, WorkAreaDto } from '@ghr/shared';
import { shiftDateOnly } from '@ghr/shared';
import { Button, FormField, Input, Modal, Select } from '@ghr/ui';
import { type SyntheticEvent, useEffect, useState } from 'react';
import { apiRequest, ClientApiError } from '@/lib/http/client-api';

interface DuplicateWeekModalProps {
  open: boolean;
  sourceWeekStart: string;
  areas: WorkAreaDto[];
  defaultAreaId: string;
  onClose: () => void;
  onDuplicated: (createdCount: number, targetWeekStart: string) => void;
}

export function DuplicateWeekModal({
  open,
  sourceWeekStart,
  areas,
  defaultAreaId,
  onClose,
  onDuplicated,
}: DuplicateWeekModalProps) {
  const [targetWeekStart, setTargetWeekStart] = useState('');
  const [areaId, setAreaId] = useState('');
  const [overrideWarnings, setOverrideWarnings] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<RosterConflict[]>([]);

  useEffect(() => {
    if (!open) return;
    setTargetWeekStart(shiftDateOnly(sourceWeekStart, 7));
    setAreaId(defaultAreaId);
    setOverrideWarnings(false);
    setError(null);
    setConflicts([]);
  }, [open, sourceWeekStart, defaultAreaId]);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ createdCount: number }>(
        '/api/v1/roster/shifts/duplicate-week',
        {
          method: 'POST',
          body: {
            sourceWeekStart,
            targetWeekStart,
            areaId: areaId || undefined,
            overrideWarnings,
            overrideReason: overrideWarnings
              ? 'Duplicación semanal aprobada con advertencias'
              : undefined,
          },
        },
      );
      onDuplicated(res.createdCount, targetWeekStart);
      onClose();
    } catch (err: unknown) {
      if (err instanceof ClientApiError) {
        setError(err.message);
        if (Array.isArray(err.details?.conflicts)) {
          setConflicts(err.details.conflicts as RosterConflict[]);
        }
      } else {
        setError('No se pudo duplicar la semana.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  const hasBlocking = conflicts.some((c) => c.severity === 'BLOCKING');
  const hasWarnings = conflicts.some((c) => c.severity === 'WARNING');

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Duplicar semana del roster"
      description={`Copia todos los turnos de la semana que inicia el ${sourceWeekStart} preservando horarios locales.`}
      maxWidthClassName="max-w-md"
    >
      <form
        onSubmit={(e) => {
          void handleSubmit(e);
        }}
        className="space-y-3.5"
      >
        {error && (
          <div
            role="alert"
            className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
          >
            {error}
          </div>
        )}

        <FormField
          id="dup-target-week"
          label="Lunes de la semana destino"
          hint="Por defecto la semana siguiente (+7 días)."
          required
        >
          <Input
            id="dup-target-week"
            type="date"
            value={targetWeekStart}
            onChange={(e) => setTargetWeekStart(e.target.value)}
            required
          />
        </FormField>

        <FormField id="dup-area" label="Alcance por área">
          <Select id="dup-area" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
            <option value="">Todas las áreas</option>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </FormField>

        {conflicts.length > 0 && (
          <div className="space-y-2 rounded-[4px] border border-[#FDE68A] bg-[#FFFBEB] p-3 text-[12px] text-[#92400E]">
            <p className="font-semibold">
              {hasBlocking
                ? 'Conflictos bloqueantes en la semana destino'
                : 'Advertencias detectadas al duplicar'}
            </p>
            <ul className="max-h-36 list-disc space-y-1 overflow-y-auto pl-4">
              {conflicts.slice(0, 8).map((c, idx) => (
                <li key={`${c.code}-${idx}`}>{c.message}</li>
              ))}
            </ul>
            {!hasBlocking && hasWarnings && (
              <label className="flex items-center gap-2 border-t border-[#FDE68A] pt-2 font-medium">
                <input
                  type="checkbox"
                  checked={overrideWarnings}
                  onChange={(e) => setOverrideWarnings(e.target.checked)}
                />
                Confirmar duplicación con advertencias
              </label>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" loading={submitting} disabled={hasBlocking}>
            Duplicar turnos
          </Button>
        </div>
      </form>
    </Modal>
  );
}
