'use client';

import type { ShiftReportDetailDto, UserRole } from '@ghr/shared';
import { formatHotelDateTime } from '@ghr/shared';
import { Button, FormField, Modal, StatusBadge, Textarea } from '@ghr/ui';
import { type SyntheticEvent, useEffect, useState } from 'react';
import { StepUpModal } from '@/components/auth/step-up-modal';
import { apiRequest, ClientApiError } from '@/lib/http/client-api';

interface ReportDetailModalProps {
  reportId: string | null;
  userRole: UserRole;
  timezone: string;
  onClose: () => void;
  onUpdated: (message: string) => void;
}

export function ReportDetailModal({
  reportId,
  userRole,
  timezone,
  onClose,
  onUpdated,
}: ReportDetailModalProps) {
  const [detail, setDetail] = useState<ShiftReportDetailDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [resolutionNote, setResolutionNote] = useState('');
  const [resolving, setResolving] = useState(false);

  const [amendOpen, setAmendOpen] = useState(false);
  const [amendReason, setAmendReason] = useState('');
  const [amendSummary, setAmendSummary] = useState('');
  const [amending, setAmending] = useState(false);

  const [stepUpOpen, setStepUpOpen] = useState(false);
  const [pendingAmendRetry, setPendingAmendRetry] = useState(false);

  const [signedLinks, setSignedLinks] = useState<
    Record<string, { url: string; expiresAt: string }>
  >({});

  useEffect(() => {
    if (!reportId) return;
    setLoading(true);
    setError(null);
    setSignedLinks({});
    setAmendOpen(false);
    setResolutionNote('');
    setAmendReason('');
    setAmendSummary('');
    void apiRequest<{ report: ShiftReportDetailDto }>(`/api/v1/reports/${reportId}`)
      .then((res) => setDetail(res.report))
      .catch((err: unknown) => {
        setError(err instanceof ClientApiError ? err.message : 'No se pudo cargar el reporte.');
      })
      .finally(() => setLoading(false));
  }, [reportId]);

  async function requestAttachmentUrl(attachmentId: string) {
    if (!detail) return;
    try {
      const res = await apiRequest<{ url: string; expiresAt: string }>(
        `/api/v1/reports/${detail.id}/attachments/${attachmentId}/url`,
      );
      setSignedLinks((prev) => ({
        ...prev,
        [attachmentId]: { url: res.url, expiresAt: res.expiresAt },
      }));
    } catch (err: unknown) {
      setError(err instanceof ClientApiError ? err.message : 'No se pudo generar el enlace.');
    }
  }

  async function handleResolve(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    setError(null);
    setResolving(true);
    try {
      const res = await apiRequest<{ report: ShiftReportDetailDto }>(
        `/api/v1/reports/${detail.id}/follow-up/resolve`,
        { method: 'POST', body: { resolutionNote } },
      );
      setDetail(res.report);
      setResolutionNote('');
      onUpdated('Seguimiento marcado como resuelto.');
    } catch (err: unknown) {
      setError(err instanceof ClientApiError ? err.message : 'No se pudo resolver el seguimiento.');
    } finally {
      setResolving(false);
    }
  }

  async function submitAmendment() {
    if (!detail) return;
    setError(null);
    setAmending(true);
    try {
      const res = await apiRequest<{ report: ShiftReportDetailDto }>(
        `/api/v1/reports/${detail.id}/amendments`,
        {
          method: 'POST',
          body: {
            reason: amendReason,
            changes: { summary: amendSummary },
          },
        },
      );
      setDetail(res.report);
      setAmendOpen(false);
      setAmendReason('');
      setAmendSummary('');
      onUpdated('Enmienda auditada registrada sin alterar el reporte original.');
    } catch (err: unknown) {
      if (err instanceof ClientApiError && err.code === 'STEP_UP_REQUIRED') {
        setPendingAmendRetry(true);
        setStepUpOpen(true);
        return;
      }
      setError(err instanceof ClientApiError ? err.message : 'No se pudo registrar la enmienda.');
    } finally {
      setAmending(false);
    }
  }

  const canResolve =
    (userRole === 'OWNER' || userRole === 'MANAGER') &&
    detail?.requiresFollowUp &&
    !detail.followUpResolvedAt;

  return (
    <>
      <Modal
        open={Boolean(reportId)}
        onClose={onClose}
        title="Detalle de reporte de turno"
        description={
          detail
            ? `${detail.employeeName} · ${detail.areaName} · Jornada ${detail.workDate}`
            : undefined
        }
        maxWidthClassName="max-w-3xl"
      >
        {loading ? (
          <p className="py-6 text-center text-[13px] text-[#6B7280]">Cargando reporte...</p>
        ) : error && !detail ? (
          <div
            role="alert"
            className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] p-3 text-[12px] text-[#991B1B]"
          >
            {error}
          </div>
        ) : detail ? (
          <div className="space-y-4 text-[13px]">
            {error && (
              <div
                role="alert"
                className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
              >
                {error}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#DEE2E6] bg-[#F8F9FA] p-3 text-[12px]">
              <span className="font-mono tabular-nums text-[#374151]">
                Turno: {detail.workDate} · {detail.localStartTime}–{detail.localEndTime}
                {detail.crossesMidnight ? ' (+1d)' : ''} · Enviado:{' '}
                {formatHotelDateTime(detail.submittedAt, timezone, 'dd/MM/yyyy')}
              </span>
              <div className="flex items-center gap-1.5">
                {detail.requiresFollowUp ? (
                  detail.followUpResolvedAt ? (
                    <StatusBadge tone="success">Seguimiento resuelto</StatusBadge>
                  ) : (
                    <StatusBadge tone="warning">Seguimiento abierto</StatusBadge>
                  )
                ) : (
                  <StatusBadge tone="neutral">Sin incidencias</StatusBadge>
                )}
                {detail.isAmended && <StatusBadge tone="info">Enmendado</StatusBadge>}
              </div>
            </div>

            <div>
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
                Resumen original (inmutable)
              </h3>
              <p className="mt-1 whitespace-pre-wrap rounded-[4px] border border-[#DEE2E6] bg-white p-3 text-[#111827]">
                {detail.summary}
              </p>
            </div>

            {detail.observations && (
              <div>
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
                  Observaciones / incidencias
                </h3>
                <p className="mt-1 whitespace-pre-wrap rounded-[4px] border border-[#DEE2E6] bg-white p-3 text-[#111827]">
                  {detail.observations}
                </p>
              </div>
            )}

            {detail.checklistSnapshot.length > 0 && (
              <div>
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
                  Checklist capturado ({detail.checklistCompletedCount}/{detail.checklistTotalCount}
                  )
                </h3>
                <ul className="mt-1 divide-y divide-[#E9ECEF] rounded-[4px] border border-[#DEE2E6]">
                  {detail.checklistSnapshot.map((item) => (
                    <li key={item.itemId} className="px-3 py-2 text-[12px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#111827]">
                          {item.checked ? '✓ ' : '○ '}
                          {item.label}
                        </span>
                        <StatusBadge tone={item.checked ? 'success' : 'neutral'}>
                          {item.checked ? 'OK' : 'Sin marcar'}
                        </StatusBadge>
                      </div>
                      {item.note && (
                        <p className="mt-1 pl-4 text-[11px] italic text-[#4B5563]">{item.note}</p>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {detail.attachments.length > 0 && (
              <div>
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
                  Fotografías adjuntas (almacenamiento privado, enlaces de 5 min)
                </h3>
                <ul className="mt-1 space-y-2">
                  {detail.attachments.map((att) => {
                    const link = signedLinks[att.id];
                    return (
                      <li
                        key={att.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#DEE2E6] px-3 py-2 text-[12px]"
                      >
                        <div>
                          <p className="font-medium text-[#111827]">{att.originalFilename}</p>
                          <p className="font-mono text-[11px] text-[#6B7280]">
                            {att.mimeType} · {(att.sizeBytes / 1024).toFixed(0)} KB
                          </p>
                        </div>
                        {link ? (
                          <a
                            href={link.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-8 items-center rounded-[4px] bg-[#1E3A5F] px-3 text-[12px] font-medium text-white hover:bg-[#162C47]"
                          >
                            Descargar foto (expira 5m)
                          </a>
                        ) : (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              void requestAttachmentUrl(att.id);
                            }}
                          >
                            Generar enlace seguro
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {detail.followUpResolvedAt && (
              <div className="rounded-[4px] border border-[#BBF7D0] bg-[#F0FDF4] p-3 text-[12px] text-[#15803D]">
                <p className="font-semibold">
                  Seguimiento resuelto por {detail.followUpResolvedByName ?? 'Administración'} ·{' '}
                  {formatHotelDateTime(detail.followUpResolvedAt, timezone, 'dd/MM/yyyy')}
                </p>
                {detail.followUpResolutionNote && (
                  <p className="mt-1 text-[#111827]">{detail.followUpResolutionNote}</p>
                )}
              </div>
            )}

            {canResolve && (
              <form
                onSubmit={(e) => {
                  void handleResolve(e);
                }}
                className="space-y-2 rounded-[4px] border border-[#FDE68A] bg-[#FFFBEB] p-3"
              >
                <FormField id="resolve-note" label="Resolver seguimiento" required>
                  <Textarea
                    id="resolve-note"
                    value={resolutionNote}
                    onChange={(e) => setResolutionNote(e.target.value)}
                    placeholder="Describí las acciones tomadas para cerrar la incidencia."
                    required
                  />
                </FormField>
                <div className="flex justify-end">
                  <Button type="submit" size="sm" loading={resolving}>
                    Marcar seguimiento resuelto
                  </Button>
                </div>
              </form>
            )}

            {detail.amendments.length > 0 && (
              <div>
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
                  Historial de enmiendas auditadas
                </h3>
                <ul className="mt-1 divide-y divide-[#E9ECEF] rounded-[4px] border border-[#BFDBFE] bg-[#EFF6FF]/40">
                  {detail.amendments.map((am) => (
                    <li key={am.id} className="space-y-1 p-3 text-[12px]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#1E3A5F]">
                          Enmienda por {am.amendedByName ?? 'Owner'}
                        </span>
                        <span className="font-mono text-[11px] text-[#6B7280]">
                          {formatHotelDateTime(am.createdAt, timezone, 'dd/MM/yyyy')}
                        </span>
                      </div>
                      <p className="text-[#374151]">
                        <strong>Motivo:</strong> {am.reason}
                      </p>
                      <pre className="overflow-x-auto rounded-[2px] border border-[#DEE2E6] bg-white p-2 font-mono text-[11px] text-[#111827]">
                        {JSON.stringify(am.changes, null, 2)}
                      </pre>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {userRole === 'OWNER' && (
              <div className="border-t border-[#DEE2E6] pt-3">
                {!amendOpen ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setAmendSummary(detail.summary);
                      setAmendOpen(true);
                    }}
                  >
                    Registrar enmienda auditada
                  </Button>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void submitAmendment();
                    }}
                    className="space-y-3 rounded-[4px] border border-[#DEE2E6] bg-[#F8F9FA] p-3"
                  >
                    <p className="text-[12px] font-semibold text-[#111827]">
                      Nueva enmienda (requiere verificación de contraseña)
                    </p>
                    <FormField id="amend-reason" label="Motivo de la corrección (mín. 10)" required>
                      <Textarea
                        id="amend-reason"
                        value={amendReason}
                        onChange={(e) => setAmendReason(e.target.value)}
                        required
                      />
                    </FormField>
                    <FormField id="amend-summary" label="Resumen corregido" required>
                      <Textarea
                        id="amend-summary"
                        value={amendSummary}
                        onChange={(e) => setAmendSummary(e.target.value)}
                        required
                      />
                    </FormField>
                    <div className="flex justify-end gap-2">
                      <Button variant="secondary" size="sm" onClick={() => setAmendOpen(false)}>
                        Cancelar
                      </Button>
                      <Button type="submit" size="sm" loading={amending}>
                        Guardar enmienda
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      <StepUpModal
        open={stepUpOpen}
        onClose={() => {
          setStepUpOpen(false);
          setPendingAmendRetry(false);
        }}
        onVerified={() => {
          setStepUpOpen(false);
          if (pendingAmendRetry) {
            setPendingAmendRetry(false);
            void submitAmendment();
          }
        }}
      />
    </>
  );
}
