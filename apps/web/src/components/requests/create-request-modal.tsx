'use client';

import type { RequestType } from '@ghr/shared';
import { Button, FormField, Input, Modal, Select, Textarea } from '@ghr/ui';
import { type SyntheticEvent, useEffect, useMemo, useState } from 'react';
import { apiRequest, ClientApiError } from '@/lib/http/client-api';

interface FormShiftOption {
  id: string;
  employeeId: string;
  employeeName: string;
  areaId: string;
  areaName: string;
  workDate: string;
  localStartTime: string;
  localEndTime: string;
  crossesMidnight: boolean;
}

interface FormColleagueOption {
  id: string;
  fullName: string;
  primaryAreaId: string | null;
}

interface RequestFormOptions {
  timezone: string;
  todayDate: string;
  ownShifts: FormShiftOption[];
  colleagues: FormColleagueOption[];
  colleagueShifts: FormShiftOption[];
}

interface CreateRequestModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}

export function CreateRequestModal({ open, onClose, onCreated }: CreateRequestModalProps) {
  const [options, setOptions] = useState<RequestFormOptions | null>(null);
  const [loadingOptions, setLoadingOptions] = useState(false);

  const [type, setType] = useState<RequestType>('LEAVE');
  const [shiftId, setShiftId] = useState('');
  const [targetEmployeeId, setTargetEmployeeId] = useState('');
  const [targetShiftId, setTargetShiftId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [reason, setReason] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setReason('');
    setLoadingOptions(true);
    void apiRequest<RequestFormOptions>('/api/v1/requests/options')
      .then((res) => {
        setOptions(res);
        setStartDate(res.todayDate);
        setEndDate(res.todayDate);
        setShiftId(res.ownShifts[0]?.id ?? '');
        setTargetEmployeeId(res.colleagues[0]?.id ?? '');
        setTargetShiftId('');
      })
      .catch((err: unknown) => {
        setError(
          err instanceof ClientApiError
            ? err.message
            : 'No se pudieron cargar tus turnos y colegas.',
        );
      })
      .finally(() => setLoadingOptions(false));
  }, [open]);

  const isShiftType = type === 'SHIFT_SWAP' || type === 'SHIFT_COVER';

  const colleagueShiftsFiltered = useMemo(() => {
    if (!options || !targetEmployeeId) return [];
    return options.colleagueShifts.filter((s) => s.employeeId === targetEmployeeId);
  }, [options, targetEmployeeId]);

  useEffect(() => {
    if (type !== 'SHIFT_SWAP') {
      setTargetShiftId('');
      return;
    }
    if (
      colleagueShiftsFiltered.length > 0 &&
      !colleagueShiftsFiltered.some((s) => s.id === targetShiftId)
    ) {
      setTargetShiftId(colleagueShiftsFiltered[0]?.id ?? '');
    } else if (colleagueShiftsFiltered.length === 0) {
      setTargetShiftId('');
    }
  }, [type, colleagueShiftsFiltered, targetShiftId]);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiRequest('/api/v1/requests', {
        method: 'POST',
        body: {
          type,
          shiftId: isShiftType ? shiftId || null : null,
          targetEmployeeId: isShiftType ? targetEmployeeId || null : null,
          targetShiftId: type === 'SHIFT_SWAP' ? targetShiftId || null : null,
          startDate: !isShiftType ? startDate || null : null,
          endDate: !isShiftType ? endDate || startDate || null : null,
          reason,
        },
      });
      onCreated();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof ClientApiError ? err.message : 'No se pudo enviar la solicitud.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Nueva solicitud"
      description="Solicitá cambios/coberturas de turno o informá fechas importantes y licencias."
    >
      {loadingOptions ? (
        <p className="py-6 text-center text-[13px] text-[#6B7280]">Cargando opciones...</p>
      ) : (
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

          <FormField id="req-type" label="Tipo de solicitud" required>
            <Select
              id="req-type"
              value={type}
              onChange={(e) => setType(e.target.value as RequestType)}
            >
              <option value="SHIFT_SWAP">Intercambio de turno (1 a 1)</option>
              <option value="SHIFT_COVER">Cobertura de turno</option>
              <option value="LEAVE">Licencia / Franco especial</option>
              <option value="UNAVAILABILITY">No disponibilidad</option>
              <option value="AVAILABILITY">Disponibilidad adicional</option>
              <option value="BIRTHDAY">Cumpleaños</option>
              <option value="PERSONAL_EVENT">Evento personal</option>
            </Select>
          </FormField>

          {isShiftType ? (
            <>
              <FormField id="req-shift" label="Tu turno afectado" required>
                <Select
                  id="req-shift"
                  value={shiftId}
                  onChange={(e) => setShiftId(e.target.value)}
                  required
                >
                  {options?.ownShifts.length === 0 ? (
                    <option value="">No tenés turnos futuros asignados</option>
                  ) : (
                    options?.ownShifts.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.workDate} · {s.localStartTime}–{s.localEndTime}
                        {s.crossesMidnight ? ' (+1d)' : ''} · {s.areaName}
                      </option>
                    ))
                  )}
                </Select>
              </FormField>

              <FormField
                id="req-colleague"
                label={type === 'SHIFT_SWAP' ? 'Colega para intercambio' : 'Colega que cubrirá'}
                required
              >
                <Select
                  id="req-colleague"
                  value={targetEmployeeId}
                  onChange={(e) => setTargetEmployeeId(e.target.value)}
                  required
                >
                  {options?.colleagues.length === 0 ? (
                    <option value="">No hay colegas activos disponibles</option>
                  ) : (
                    options?.colleagues.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fullName}
                      </option>
                    ))
                  )}
                </Select>
              </FormField>

              {type === 'SHIFT_SWAP' && (
                <FormField id="req-target-shift" label="Turno del colega a intercambiar" required>
                  <Select
                    id="req-target-shift"
                    value={targetShiftId}
                    onChange={(e) => setTargetShiftId(e.target.value)}
                    required
                  >
                    {colleagueShiftsFiltered.length === 0 ? (
                      <option value="">El colega no tiene turnos futuros asignados</option>
                    ) : (
                      colleagueShiftsFiltered.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.workDate} · {s.localStartTime}–{s.localEndTime}
                          {s.crossesMidnight ? ' (+1d)' : ''} · {s.areaName}
                        </option>
                      ))
                    )}
                  </Select>
                </FormField>
              )}
            </>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField id="req-start-date" label="Fecha inicio" required>
                <Input
                  id="req-start-date"
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    const next = e.target.value;
                    setStartDate(next);
                    if (!endDate || endDate < next) {
                      setEndDate(next);
                    }
                  }}
                  required
                />
              </FormField>
              <FormField id="req-end-date" label="Fecha fin" hint="Opcional para un solo día">
                <Input
                  id="req-end-date"
                  type="date"
                  value={endDate}
                  min={startDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </FormField>
            </div>
          )}

          <FormField id="req-reason" label="Motivo / detalle" required>
            <Textarea
              id="req-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explicá brevemente el motivo de la solicitud (mínimo 5 caracteres)."
              maxLength={600}
              required
            />
          </FormField>

          <div className="flex justify-end gap-2 border-t border-[#E9ECEF] pt-3">
            <Button variant="secondary" onClick={onClose} disabled={submitting}>
              Cancelar
            </Button>
            <Button type="submit" loading={submitting}>
              Enviar solicitud
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
