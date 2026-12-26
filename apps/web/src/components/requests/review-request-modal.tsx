'use client';

import type { RosterConflict, ShiftRequestDto } from '@ghr/shared';
import { generateUuidV7 } from '@ghr/shared';
import { Button, FormField, Modal, Textarea } from '@ghr/ui';
import { type SyntheticEvent, useEffect, useState } from 'react';
import { apiRequest, ClientApiError } from '@/lib/http/client-api';

interface ReviewRequestModalProps {
  request: ShiftRequestDto | null;
  typeLabel: string;
  onClose: () => void;
  onReviewed: (message: string) => void;
}

export function ReviewRequestModal({
  request,
  typeLabel,
  onClose,
  onReviewed,
}: ReviewRequestModalProps) {
  const [decision, setDecision] = useState<'APPROVE' | 'REJECT'>('APPROVE');
  const [comment, setComment] = useState('');
  const [overrideWarnings, setOverrideWarnings] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [conflicts, setConflicts] = useState<RosterConflict[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!request) return;
    setDecision('APPROVE');
    setComment('');
    setOverrideWarnings(false);
    setConflicts([]);
    setError(null);
    setIdempotencyKey(generateUuidV7());
  }, [request]);

  const hasBlocking = conflicts.some((c) => c.severity === 'BLOCKING');
  const hasWarnings = conflicts.some((c) => c.severity === 'WARNING');

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!request) return;

    setError(null);
    if (decision === 'REJECT' && comment.trim().length < 5) {
      setError('El comentario es obligatorio para rechazar una solicitud (mínimo 5 caracteres).');
      return;
    }

    setSubmitting(true);
    try {
      await apiRequest(`/api/v1/requests/${request.id}/review`, {
        method: 'POST',
        idempotencyKey,
        body: {
          decision,
          comment: comment.trim() || null,
          expectedVersion: request.version,
          overrideWarnings,
        },
      });
      onReviewed(
        decision === 'APPROVE'
          ? 'Solicitud aprobada y aplicada correctamente.'
          : 'Solicitud rechazada. El empleado fue notificado.',
      );
      onClose();
    } catch (err: unknown) {
      if (err instanceof ClientApiError) {
        setError(err.message);
        if (Array.isArray(err.details?.conflicts)) {
          setConflicts(err.details.conflicts as RosterConflict[]);
        }
        // Generate a fresh key when changing parameters after a validation/conflict rejection.
        setIdempotencyKey(generateUuidV7());
      } else {
        setError('No se pudo procesar la solicitud.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={Boolean(request)}
      onClose={onClose}
      title="Revisar solicitud"
      description={request ? `${typeLabel} · ${request.requesterName}` : undefined}
    >
      {request && (
        <form
          onSubmit={(e) => {
            void handleSubmit(e);
          }}
          className="space-y-3.5"
        >
          <div className="space-y-1.5 rounded-[4px] border border-[#DEE2E6] bg-[#F8F9FA] p-3 text-[12px] text-[#374151]">
            <p>
              <strong>Solicitante:</strong> {request.requesterName}
              {request.areaName ? ` (${request.areaName})` : ''}
            </p>
            {request.shiftSummary && (
              <p className="font-mono tabular-nums">
                <strong>Turno origen:</strong> {request.shiftSummary.workDate} ·{' '}
                {request.shiftSummary.localStartTime}–{request.shiftSummary.localEndTime} (
                {request.shiftSummary.areaName})
              </p>
            )}
            {request.targetEmployeeName && (
              <p>
                <strong>Colega involucrado:</strong> {request.targetEmployeeName}
              </p>
            )}
            {request.targetShiftSummary && (
              <p className="font-mono tabular-nums">
                <strong>Turno destino:</strong> {request.targetShiftSummary.workDate} ·{' '}
                {request.targetShiftSummary.localStartTime}–
                {request.targetShiftSummary.localEndTime} ({request.targetShiftSummary.areaName})
              </p>
            )}
            {request.startDate && (
              <p className="font-mono tabular-nums">
                <strong>Fecha(s):</strong> {request.startDate}
                {request.endDate && request.endDate !== request.startDate
                  ? ` a ${request.endDate}`
                  : ''}
              </p>
            )}
            <p className="border-t border-[#DEE2E6] pt-1.5">
              <strong>Motivo:</strong> {request.reason}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
            >
              {error}
            </div>
          )}

          <div className="inline-flex w-full rounded-[4px] border border-[#CED4DA] bg-[#F8F9FA] p-0.5">
            <button
              type="button"
              onClick={() => {
                setDecision('APPROVE');
                setError(null);
              }}
              className={`flex-1 rounded-[2px] py-1.5 text-[12px] font-medium ${
                decision === 'APPROVE' ? 'bg-[#15803D] text-white' : 'text-[#374151] hover:bg-white'
              }`}
            >
              Aprobar
            </button>
            <button
              type="button"
              onClick={() => {
                setDecision('REJECT');
                setError(null);
                setConflicts([]);
              }}
              className={`flex-1 rounded-[2px] py-1.5 text-[12px] font-medium ${
                decision === 'REJECT' ? 'bg-[#B91C1C] text-white' : 'text-[#374151] hover:bg-white'
              }`}
            >
              Rechazar
            </button>
          </div>

          {decision === 'APPROVE' && conflicts.length > 0 && (
            <div
              role="alert"
              className={
                hasBlocking
                  ? 'space-y-2 rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] p-3 text-[12px] text-[#991B1B]'
                  : 'space-y-2 rounded-[4px] border border-[#FDE68A] bg-[#FFFBEB] p-3 text-[12px] text-[#92400E]'
              }
            >
              <p className="font-semibold">
                {hasBlocking
                  ? 'Conflictos bloqueantes impiden aprobar este cambio'
                  : 'Advertencias laborales detectadas'}
              </p>
              <ul className="list-disc space-y-1 pl-4">
                {conflicts.map((c, idx) => (
                  <li key={`${c.code}-${idx}`}>{c.message}</li>
                ))}
              </ul>
              {!hasBlocking && hasWarnings && (
                <label className="flex items-center gap-2 border-t border-[#FDE68A] pt-2 font-medium">
                  <input
                    type="checkbox"
                    checked={overrideWarnings}
                    onChange={(e) => setOverrideWarnings(e.target.checked)}
                    className="h-4 w-4 rounded-[2px]"
                  />
                  Confirmar aprobación bajo excepción auditada
                </label>
              )}
            </div>
          )}

          <FormField
            id="review-comment"
            label={decision === 'REJECT' ? 'Comentario de rechazo (obligatorio)' : 'Comentario'}
            required={decision === 'REJECT'}
          >
            <Textarea
              id="review-comment"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={
                decision === 'REJECT'
                  ? 'Explicá el motivo del rechazo (mínimo 5 caracteres).'
                  : 'Observación opcional para el empleado.'
              }
              maxLength={500}
              required={decision === 'REJECT'}
            />
          </FormField>

          <div className="flex justify-end gap-2 border-t border-[#E9ECEF] pt-3">
            <Button variant="secondary" onClick={onClose} disabled={submitting}>
              Cancelar
            </Button>
            <Button
              type="submit"
              variant={decision === 'REJECT' ? 'danger' : 'primary'}
              loading={submitting}
              disabled={
                decision === 'APPROVE' && (hasBlocking || (hasWarnings && !overrideWarnings))
              }
            >
              {decision === 'REJECT' ? 'Confirmar rechazo' : 'Confirmar aprobación'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
