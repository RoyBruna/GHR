'use client';

import type {
  RosterConflict,
  RosterConflictReport,
  ShiftDto,
  ShiftStatus,
  WorkAreaDto,
} from '@ghr/shared';
import { Button, ConfirmDialog, FormField, Input, Modal, Select, Textarea } from '@ghr/ui';
import { type SyntheticEvent, useEffect, useState } from 'react';
import { apiRequest, ClientApiError } from '@/lib/http/client-api';

export interface RosterEmployeeOption {
  id: string;
  fullName: string;
  email: string;
  primaryAreaId: string | null;
}

interface ShiftFormModalProps {
  open: boolean;
  initialDate: string;
  editingShift: ShiftDto | null;
  areas: WorkAreaDto[];
  employees: RosterEmployeeOption[];
  onClose: () => void;
  onSaved: () => void;
  onOpenHistory?: (shift: ShiftDto) => void;
}

interface PreviewResponse {
  interval: {
    startsAt: string;
    endsAt: string;
    crossesMidnight: boolean;
    durationMinutes: number;
  };
  report: RosterConflictReport;
}

export function ShiftFormModal({
  open,
  initialDate,
  editingShift,
  areas,
  employees,
  onClose,
  onSaved,
  onOpenHistory,
}: ShiftFormModalProps) {
  const [workDate, setWorkDate] = useState(initialDate);
  const [startTime, setStartTime] = useState('07:00');
  const [endTime, setEndTime] = useState('15:00');
  const [areaId, setAreaId] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [status, setStatus] = useState<ShiftStatus>('SCHEDULED');
  const [notes, setNotes] = useState('');
  const [overrideWarnings, setOverrideWarnings] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');

  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverConflicts, setServerConflicts] = useState<RosterConflict[]>([]);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setServerConflicts([]);
    setOverrideWarnings(false);
    setOverrideReason('');

    if (editingShift) {
      setWorkDate(editingShift.workDate);
      setStartTime(editingShift.localStartTime);
      setEndTime(editingShift.localEndTime);
      setAreaId(editingShift.areaId);
      setEmployeeId(editingShift.employeeId);
      setStatus(editingShift.status);
      setNotes(editingShift.notes ?? '');
    } else {
      setWorkDate(initialDate);
      setStartTime('07:00');
      setEndTime('15:00');
      const defaultArea = areas[0]?.id ?? '';
      const defaultEmp = employees[0]?.id ?? '';
      setAreaId(defaultArea);
      setEmployeeId(defaultEmp);
      setStatus('SCHEDULED');
      setNotes('');
    }
  }, [open, editingShift, initialDate, areas, employees]);

  useEffect(() => {
    if (!open || !workDate || !startTime || !endTime || !employeeId) {
      setPreview(null);
      return;
    }

    const timer = window.setTimeout(() => {
      setPreviewLoading(true);
      void apiRequest<PreviewResponse>('/api/v1/roster/shifts/preview-conflicts', {
        method: 'POST',
        body: {
          shiftId: editingShift?.id,
          workDate,
          startTime,
          endTime,
          employeeId,
        },
      })
        .then((res) => {
          setPreview(res);
          setServerConflicts([]);
        })
        .catch(() => {
          setPreview(null);
        })
        .finally(() => {
          setPreviewLoading(false);
        });
    }, 250);

    return () => window.clearTimeout(timer);
  }, [open, editingShift?.id, workDate, startTime, endTime, employeeId]);

  const activeConflicts =
    serverConflicts.length > 0 ? serverConflicts : (preview?.report.conflicts ?? []);
  const hasBlocking = activeConflicts.some((c) => c.severity === 'BLOCKING');
  const hasWarnings = activeConflicts.some((c) => c.severity === 'WARNING');

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (editingShift) {
        await apiRequest(`/api/v1/roster/shifts/${editingShift.id}`, {
          method: 'PATCH',
          body: {
            workDate,
            startTime,
            endTime,
            areaId,
            employeeId,
            status,
            notes: notes.trim() || null,
            expectedVersion: editingShift.version,
            overrideWarnings,
            overrideReason: overrideReason.trim() || undefined,
          },
        });
      } else {
        await apiRequest('/api/v1/roster/shifts', {
          method: 'POST',
          body: {
            workDate,
            startTime,
            endTime,
            areaId,
            employeeId,
            status,
            notes: notes.trim() || null,
            overrideWarnings,
            overrideReason: overrideReason.trim() || undefined,
          },
        });
      }
      onSaved();
      onClose();
    } catch (err: unknown) {
      if (err instanceof ClientApiError) {
        setError(err.message);
        const rawConflicts = err.details?.conflicts;
        if (Array.isArray(rawConflicts)) {
          setServerConflicts(rawConflicts as RosterConflict[]);
        }
      } else {
        setError('No se pudo guardar el turno.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!editingShift) return;
    setDeleting(true);
    setError(null);
    try {
      await apiRequest(`/api/v1/roster/shifts/${editingShift.id}`, {
        method: 'DELETE',
        body: { expectedVersion: editingShift.version, reason: 'Eliminado desde panel de roster' },
      });
      setDeleteOpen(false);
      onSaved();
      onClose();
    } catch (err: unknown) {
      setDeleteOpen(false);
      setError(err instanceof ClientApiError ? err.message : 'No se pudo eliminar el turno.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={editingShift ? 'Editar o reasignar turno' : 'Nuevo turno de roster'}
        description="Los turnos nocturnos (ej. 22:00–06:00) se registran en la fecha de inicio y cruzan al día siguiente."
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

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FormField id="shift-date" label="Fecha jornada" required>
              <Input
                id="shift-date"
                type="date"
                value={workDate}
                onChange={(e) => setWorkDate(e.target.value)}
                required
              />
            </FormField>
            <FormField id="shift-start" label="Inicio (local)" required>
              <Input
                id="shift-start"
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                required
              />
            </FormField>
            <FormField id="shift-end" label="Fin (local)" required>
              <Input
                id="shift-end"
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                required
              />
            </FormField>
          </div>

          {preview && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#DEE2E6] bg-[#F8F9FA] px-3 py-2 text-[12px] text-[#374151]">
              <span className="font-mono tabular-nums">
                Duración: {(preview.interval.durationMinutes / 60).toFixed(1)} h
                {preview.interval.crossesMidnight ? ' · Cruza medianoche (+1d)' : ''}
              </span>
              {previewLoading && <span className="text-[#6B7280]">Verificando conflictos...</span>}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField id="shift-area" label="Área" required>
              <Select
                id="shift-area"
                value={areaId}
                onChange={(e) => setAreaId(e.target.value)}
                required
              >
                {areas.map((area) => (
                  <option key={area.id} value={area.id}>
                    {area.name}
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField id="shift-employee" label="Empleado asignado" required>
              <Select
                id="shift-employee"
                value={employeeId}
                onChange={(e) => {
                  const nextEmpId = e.target.value;
                  setEmployeeId(nextEmpId);
                  if (!editingShift) {
                    const emp = employees.find((item) => item.id === nextEmpId);
                    if (emp?.primaryAreaId) {
                      setAreaId(emp.primaryAreaId);
                    }
                  }
                }}
                required
              >
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.fullName}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          <FormField id="shift-status" label="Estado">
            <Select
              id="shift-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as ShiftStatus)}
            >
              <option value="SCHEDULED">Programado</option>
              <option value="CONFIRMED">Confirmado</option>
              <option value="COVERED">Cubierto</option>
              <option value="SWAP_PENDING">Cambio pendiente</option>
              <option value="ABSENT">Ausente</option>
            </Select>
          </FormField>

          <FormField id="shift-notes" label="Notas operativas">
            <Textarea
              id="shift-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Cobertura de check-in grupal, cierre de caja..."
              maxLength={500}
            />
          </FormField>

          {activeConflicts.length > 0 && (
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
                  ? 'Conflictos bloqueantes detectados (no se puede guardar)'
                  : 'Advertencias laborales detectadas'}
              </p>
              <ul className="list-disc space-y-1 pl-4">
                {activeConflicts.map((c, idx) => (
                  <li key={`${c.code}-${idx}`}>{c.message}</li>
                ))}
              </ul>

              {!hasBlocking && hasWarnings && (
                <div className="space-y-2 border-t border-[#FDE68A] pt-2">
                  <label className="flex items-center gap-2 font-medium text-[#78350F]">
                    <input
                      type="checkbox"
                      checked={overrideWarnings}
                      onChange={(e) => setOverrideWarnings(e.target.checked)}
                      className="h-4 w-4 rounded-[2px] border-[#D97706]"
                    />
                    Confirmar asignación bajo excepción auditada
                  </label>
                  {overrideWarnings && (
                    <Input
                      aria-label="Motivo de excepción"
                      placeholder="Motivo de la excepción (se registra en auditoría)"
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                    />
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E9ECEF] pt-3">
            <div className="flex items-center gap-2">
              {editingShift && (
                <>
                  <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)}>
                    Eliminar
                  </Button>
                  {onOpenHistory && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onOpenHistory(editingShift)}
                    >
                      Historial (v{editingShift.version})
                    </Button>
                  )}
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Button variant="secondary" onClick={onClose} disabled={submitting}>
                Cancelar
              </Button>
              <Button
                type="submit"
                loading={submitting}
                disabled={hasBlocking || (hasWarnings && !overrideWarnings)}
              >
                {editingShift ? 'Guardar cambios' : 'Crear turno'}
              </Button>
            </div>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={deleteOpen}
        title="Eliminar turno del roster"
        description={`¿Confirmás eliminar el turno de ${editingShift?.employeeName ?? ''} (${editingShift?.workDate ?? ''})? El cambio quedará asentado en el historial inmutable.`}
        confirmLabel="Eliminar turno"
        destructive
        loading={deleting}
        onCancel={() => setDeleteOpen(false)}
        onConfirm={() => {
          void handleDelete();
        }}
      />
    </>
  );
}
