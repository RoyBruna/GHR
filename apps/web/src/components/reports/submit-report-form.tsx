'use client';

import type { ChecklistTemplateDto, ShiftReportDetailDto } from '@ghr/shared';
import { generateUuidV7, REPORT_ATTACHMENT_MAX_BYTES, REPORT_MAX_ATTACHMENTS } from '@ghr/shared';
import { Button, FormField, Input, Panel, Select, Textarea } from '@ghr/ui';
import { type SyntheticEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { apiRequest, apiUploadFile, ClientApiError } from '@/lib/http/client-api';

interface SubmittableShift {
  shiftId: string;
  workDate: string;
  localStartTime: string;
  localEndTime: string;
  crossesMidnight: boolean;
  areaId: string;
  areaName: string;
  template: ChecklistTemplateDto | null;
}

interface SubmitReportFormProps {
  onSubmitted: (message: string) => void;
}

export function SubmitReportForm({ onSubmitted }: SubmitReportFormProps) {
  const [shifts, setShifts] = useState<SubmittableShift[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedShiftId, setSelectedShiftId] = useState('');

  const [checks, setChecks] = useState<Record<string, { checked: boolean; note: string }>>({});
  const [summary, setSummary] = useState('');
  const [observations, setObservations] = useState('');
  const [requiresFollowUp, setRequiresFollowUp] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateUuidV7());

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadShifts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ shifts: SubmittableShift[] }>(
        '/api/v1/reports/submittable-shifts',
      );
      setShifts(res.shifts);
      setSelectedShiftId(res.shifts[0]?.shiftId ?? '');
    } catch (err: unknown) {
      setError(
        err instanceof ClientApiError
          ? err.message
          : 'No se pudieron cargar tus turnos pendientes de reporte.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadShifts();
  }, [loadShifts]);

  const activeShift = useMemo(
    () => shifts.find((s) => s.shiftId === selectedShiftId) ?? null,
    [shifts, selectedShiftId],
  );

  useEffect(() => {
    const initial: Record<string, { checked: boolean; note: string }> = {};
    for (const item of activeShift?.template?.items ?? []) {
      initial[item.id] = { checked: false, note: '' };
    }
    setChecks(initial);
  }, [activeShift]);

  function handleFileChange(fileList: FileList | null) {
    if (!fileList) return;
    const incoming = Array.from(fileList);
    if (incoming.length > REPORT_MAX_ATTACHMENTS) {
      setError(`Solo podés adjuntar hasta ${REPORT_MAX_ATTACHMENTS} fotografías por reporte.`);
      return;
    }
    const oversized = incoming.find((f) => f.size > REPORT_ATTACHMENT_MAX_BYTES);
    if (oversized) {
      setError(`La imagen "${oversized.name}" supera el límite de 4 MB.`);
      return;
    }
    setError(null);
    setFiles(incoming);
  }

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeShift) return;

    setError(null);
    const templateItems = activeShift.template?.items ?? [];
    const missingRequired = templateItems.filter(
      (item) => item.isRequired && !checks[item.id]?.checked,
    );
    if (missingRequired.length > 0) {
      setError(
        `Completá los ítems obligatorios del checklist: ${missingRequired.map((i) => i.label).join(', ')}.`,
      );
      return;
    }

    setSubmitting(true);
    try {
      const created = await apiRequest<{ report: ShiftReportDetailDto }>('/api/v1/reports', {
        method: 'POST',
        idempotencyKey,
        body: {
          shiftId: activeShift.shiftId,
          checklistResponses: templateItems.map((item) => ({
            itemId: item.id,
            checked: checks[item.id]?.checked ?? false,
            note: (() => {
              const trimmed = checks[item.id]?.note.trim();
              return trimmed && trimmed.length > 0 ? trimmed : null;
            })(),
          })),
          summary,
          observations: observations.trim() || null,
          requiresFollowUp,
        },
      });

      const failedUploads: string[] = [];
      for (const file of files) {
        const formData = new FormData();
        formData.append('file', file);
        try {
          await apiUploadFile(`/api/v1/reports/${created.report.id}/attachments`, formData);
        } catch {
          failedUploads.push(file.name);
        }
      }

      setSummary('');
      setObservations('');
      setRequiresFollowUp(false);
      setFiles([]);
      setIdempotencyKey(generateUuidV7());
      await loadShifts();

      if (failedUploads.length > 0) {
        onSubmitted(
          `Reporte enviado, pero no se pudieron adjuntar: ${failedUploads.join(', ')}. Podés reintentar desde el detalle.`,
        );
      } else {
        onSubmitted('Reporte de fin de turno enviado correctamente (registro inmutable).');
      }
    } catch (err: unknown) {
      setError(err instanceof ClientApiError ? err.message : 'No se pudo enviar el reporte.');
      setIdempotencyKey(generateUuidV7());
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <Panel title="Nuevo reporte de fin de turno">
        <p className="py-6 text-center text-[13px] text-[#6B7280]">
          Buscando turnos pendientes de cierre...
        </p>
      </Panel>
    );
  }

  if (shifts.length === 0) {
    return (
      <Panel title="Nuevo reporte de fin de turno">
        <p className="py-6 text-center text-[13px] text-[#4B5563]">
          No tenés turnos de los últimos 7 días pendientes de reporte.
        </p>
      </Panel>
    );
  }

  return (
    <Panel
      title="Enviar reporte de fin de turno"
      description="Una vez enviado, el contenido original queda sellado como registro inmutable."
    >
      <form
        onSubmit={(e) => {
          void handleSubmit(e);
        }}
        className="space-y-4"
      >
        {error && (
          <div
            role="alert"
            className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
          >
            {error}
          </div>
        )}

        <FormField id="rep-shift" label="Turno a cerrar" required>
          <Select
            id="rep-shift"
            value={selectedShiftId}
            onChange={(e) => setSelectedShiftId(e.target.value)}
            required
          >
            {shifts.map((s) => (
              <option key={s.shiftId} value={s.shiftId}>
                {s.workDate} · {s.localStartTime}–{s.localEndTime}
                {s.crossesMidnight ? ' (+1d)' : ''} · {s.areaName}
              </option>
            ))}
          </Select>
        </FormField>

        {activeShift?.template && activeShift.template.items.length > 0 && (
          <div className="rounded-[4px] border border-[#DEE2E6] bg-[#F8F9FA] p-3">
            <p className="text-[12px] font-semibold text-[#111827]">
              Checklist: {activeShift.template.name}
            </p>
            {activeShift.template.description && (
              <p className="mt-0.5 text-[11px] text-[#6B7280]">
                {activeShift.template.description}
              </p>
            )}
            <div className="mt-3 divide-y divide-[#DEE2E6] rounded-[4px] border border-[#DEE2E6] bg-white">
              {activeShift.template.items.map((item) => {
                const state = checks[item.id] ?? { checked: false, note: '' };
                return (
                  <div key={item.id} className="space-y-2 p-3">
                    <label className="flex items-start gap-2.5 text-[13px] text-[#111827]">
                      <input
                        type="checkbox"
                        checked={state.checked}
                        onChange={(e) =>
                          setChecks((prev) => ({
                            ...prev,
                            [item.id]: { ...state, checked: e.target.checked },
                          }))
                        }
                        className="mt-0.5 h-4 w-4 rounded-[2px] border-[#CED4DA]"
                      />
                      <span>
                        {item.label}
                        {item.isRequired && (
                          <span className="ml-1.5 text-[11px] font-medium text-[#B91C1C]">
                            Obligatorio
                          </span>
                        )}
                      </span>
                    </label>
                    <Input
                      aria-label={`Nota opcional para ${item.label}`}
                      placeholder="Nota opcional..."
                      value={state.note}
                      maxLength={300}
                      onChange={(e) =>
                        setChecks((prev) => ({
                          ...prev,
                          [item.id]: { ...state, note: e.target.value },
                        }))
                      }
                      className="h-8 text-[12px]"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <FormField id="rep-summary" label="Resumen de tareas realizadas" required>
          <Textarea
            id="rep-summary"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Detallá las tareas principales completadas durante el turno."
            maxLength={2000}
            required
          />
        </FormField>

        <FormField id="rep-observations" label="Observaciones / incidencias importantes">
          <Textarea
            id="rep-observations"
            value={observations}
            onChange={(e) => setObservations(e.target.value)}
            placeholder="Novedades relevantes para recepción, mantenimiento o el próximo turno."
            maxLength={2000}
          />
        </FormField>

        <label className="flex items-center gap-2 rounded-[4px] border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-[13px] font-medium text-[#92400E]">
          <input
            type="checkbox"
            checked={requiresFollowUp}
            onChange={(e) => setRequiresFollowUp(e.target.checked)}
            className="h-4 w-4 rounded-[2px]"
          />
          Requiere seguimiento (notifica inmediatamente a administración / jefe de turno)
        </label>

        <FormField
          id="rep-photos"
          label="Fotografías opcionales (JPEG, PNG o WebP)"
          hint={`Hasta ${REPORT_MAX_ATTACHMENTS} imágenes, máx. 4 MB cada una. Se eliminan metadatos EXIF automáticamente.`}
        >
          <input
            id="rep-photos"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            onChange={(e) => handleFileChange(e.target.files)}
            className="block w-full rounded-[4px] border border-[#CED4DA] bg-white px-2.5 py-2 text-[12px] text-[#374151]"
          />
          {files.length > 0 && (
            <p className="mt-1 font-mono text-[11px] text-[#4B5563]">
              Seleccionadas: {files.map((f) => f.name).join(', ')}
            </p>
          )}
        </FormField>

        <div className="flex justify-end border-t border-[#E9ECEF] pt-3">
          <Button type="submit" loading={submitting}>
            Enviar reporte inmutable
          </Button>
        </div>
      </form>
    </Panel>
  );
}
