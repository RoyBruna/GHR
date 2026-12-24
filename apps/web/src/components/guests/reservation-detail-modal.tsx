'use client';

import type { PaymentMethod, ReservationDetailDto } from '@ghr/shared';
import { formatHotelDateTime, formatMoneyCents, PAYMENT_METHODS } from '@ghr/shared';
import { Button, FormField, Input, Modal, Select, StatusBadge } from '@ghr/ui';
import { type SubmitEvent, useCallback, useEffect, useState } from 'react';
import { apiRequest, ClientApiError } from '@/lib/http/client-api';
import {
  DOCUMENT_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  PAYMENT_STATUS_TONES,
  RESERVATION_STATUS_LABELS,
  RESERVATION_STATUS_TONES,
  ROOM_TYPE_LABELS,
} from './guest-labels';

interface ReservationDetailModalProps {
  reservationId: string | null;
  timezone: string;
  canRecordPayments: boolean;
  onClose: () => void;
  onChanged: (message: string) => void;
}

export function ReservationDetailModal({
  reservationId,
  timezone,
  canRecordPayments,
  onClose,
  onChanged,
}: ReservationDetailModalProps) {
  const [detail, setDetail] = useState<ReservationDetailDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('CASH');
  const [payDetail, setPayDetail] = useState('');
  const [payRef, setPayRef] = useState('');

  const loadDetail = useCallback(async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ reservation: ReservationDetailDto }>(
        `/api/v1/reservations/${id}`,
      );
      setDetail(res.reservation);
    } catch (err: unknown) {
      setError(err instanceof ClientApiError ? err.message : 'No se pudo cargar la reserva.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!reservationId) {
      setDetail(null);
      return;
    }
    setReason('');
    setPayAmount('');
    setPayRef('');
    setPayDetail('');
    void loadDetail(reservationId);
  }, [reservationId, loadDetail]);

  async function runTransition(
    endpoint: 'check-in' | 'check-out' | 'cancel' | 'no-show',
    label: string,
  ) {
    if (!detail) return;
    setActing(true);
    setError(null);
    try {
      const res = await apiRequest<{ reservation: ReservationDetailDto }>(
        `/api/v1/reservations/${detail.id}/${endpoint}`,
        {
          method: 'POST',
          idempotencyKey:
            endpoint === 'check-in' || endpoint === 'check-out'
              ? globalThis.crypto.randomUUID()
              : undefined,
          body: {
            expectedVersion: detail.version,
            reason: reason.trim() || undefined,
          },
        },
      );
      setDetail(res.reservation);
      onChanged(`${label} registrado (${res.reservation.confirmationCode}).`);
    } catch (err: unknown) {
      setError(err instanceof ClientApiError ? err.message : 'No se pudo actualizar la reserva.');
    } finally {
      setActing(false);
    }
  }

  async function handleRecordPayment(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    const normalized = payAmount.replace(',', '.').trim();
    const num = Number.parseFloat(normalized);
    if (!Number.isFinite(num) || num <= 0) {
      setError('Ingresá un monto de pago válido.');
      return;
    }
    setActing(true);
    setError(null);
    try {
      const res = await apiRequest<{ reservation: ReservationDetailDto }>(
        `/api/v1/reservations/${detail.id}/payments`,
        {
          method: 'POST',
          idempotencyKey: globalThis.crypto.randomUUID(),
          body: {
            amountCents: Math.round(num * 100),
            paymentMethod: payMethod,
            paymentMethodDetail: payMethod === 'OTHER' ? payDetail.trim() : null,
            reference: payRef.trim() || null,
            currencyCode: detail.currencyCode,
          },
        },
      );
      setDetail(res.reservation);
      setPayAmount('');
      setPayRef('');
      setPayDetail('');
      onChanged(`Pago registrado en ${res.reservation.confirmationCode}.`);
    } catch (err: unknown) {
      setError(err instanceof ClientApiError ? err.message : 'No se pudo registrar el pago.');
    } finally {
      setActing(false);
    }
  }

  const remainingCents = detail ? Math.max(0, detail.totalAmountCents - detail.paidAmountCents) : 0;

  return (
    <Modal
      open={Boolean(reservationId)}
      title={detail ? `Reserva ${detail.confirmationCode}` : 'Detalle de reserva'}
      description={
        detail
          ? `Hab. ${detail.roomNumber} (${ROOM_TYPE_LABELS[detail.roomType]}) · ${detail.guestFullName}`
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
      {loading && <p className="text-[13px] text-[#6B7280]">Cargando detalle...</p>}
      {error && (
        <div
          role="alert"
          className="mb-3 rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
        >
          {error}
        </div>
      )}

      {detail && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 rounded-[4px] border border-[#DEE2E6] bg-[#F8F9FA] p-3 text-[12px] sm:grid-cols-4">
            <div>
              <p className="text-[10px] font-semibold uppercase text-[#6B7280]">Estado</p>
              <div className="mt-1">
                <StatusBadge tone={RESERVATION_STATUS_TONES[detail.status]}>
                  {RESERVATION_STATUS_LABELS[detail.status]}
                </StatusBadge>
              </div>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase text-[#6B7280]">Fechas</p>
              <p className="mt-1 font-mono tabular-nums text-[#111827]">
                {detail.checkInDate} → {detail.checkOutDate}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase text-[#6B7280]">Huéspedes</p>
              <p className="mt-1 font-mono tabular-nums text-[#111827]">
                {detail.guestsCount} ({detail.companionsCount} acomp.)
              </p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase text-[#6B7280]">Pago</p>
              <div className="mt-1">
                <StatusBadge tone={PAYMENT_STATUS_TONES[detail.paymentStatus]}>
                  {PAYMENT_STATUS_LABELS[detail.paymentStatus]}
                </StatusBadge>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 text-[12px] sm:grid-cols-2">
            <div className="rounded-[4px] border border-[#DEE2E6] p-3">
              <p className="text-[10px] font-semibold uppercase text-[#6B7280]">Huésped titular</p>
              <p className="mt-1 font-medium text-[#111827]">{detail.guestFullName}</p>
              <p className="font-mono text-[#4B5563]">
                {DOCUMENT_TYPE_LABELS[detail.guestDocumentType]}: {detail.guestDocumentNumber} ·{' '}
                {detail.guestNationality}
              </p>
              {detail.actualCheckInAt && (
                <p className="mt-1 text-[11px] text-[#6B7280]">
                  Check-in real: {formatHotelDateTime(detail.actualCheckInAt, timezone)}
                </p>
              )}
              {detail.actualCheckOutAt && (
                <p className="text-[11px] text-[#6B7280]">
                  Check-out real: {formatHotelDateTime(detail.actualCheckOutAt, timezone)}
                </p>
              )}
            </div>
            <div className="rounded-[4px] border border-[#DEE2E6] p-3">
              <p className="text-[10px] font-semibold uppercase text-[#6B7280]">
                Resumen financiero
              </p>
              <p className="mt-1 font-mono tabular-nums text-[#111827]">
                Total: {formatMoneyCents(detail.totalAmountCents, detail.currencyCode)}
              </p>
              <p className="font-mono tabular-nums text-[#15803D]">
                Pagado: {formatMoneyCents(detail.paidAmountCents, detail.currencyCode)}
              </p>
              <p className="font-mono tabular-nums text-[#4B5563]">
                Saldo: {formatMoneyCents(remainingCents, detail.currencyCode)}
              </p>
            </div>
          </div>

          {(detail.status === 'RESERVED' || detail.status === 'CHECKED_IN') && (
            <div className="space-y-2 rounded-[4px] border border-[#DEE2E6] bg-white p-3">
              <p className="text-[12px] font-semibold text-[#111827]">Acciones de estadía</p>
              <FormField id="transition-reason" label="Nota / motivo (opcional)">
                <Input
                  id="transition-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Ej. Llegada anticipada / cancelación solicitada por huésped"
                />
              </FormField>
              <div className="flex flex-wrap gap-2 pt-1">
                {detail.status === 'RESERVED' && (
                  <>
                    <Button
                      loading={acting}
                      onClick={() => void runTransition('check-in', 'Check-in')}
                    >
                      Confirmar check-in
                    </Button>
                    <Button
                      variant="secondary"
                      loading={acting}
                      onClick={() => void runTransition('no-show', 'No-show')}
                    >
                      Marcar no-show
                    </Button>
                    <Button
                      variant="danger"
                      loading={acting}
                      onClick={() => void runTransition('cancel', 'Cancelación')}
                    >
                      Cancelar reserva
                    </Button>
                  </>
                )}
                {detail.status === 'CHECKED_IN' && (
                  <Button
                    loading={acting}
                    onClick={() => void runTransition('check-out', 'Check-out')}
                  >
                    Confirmar check-out
                  </Button>
                )}
              </div>
            </div>
          )}

          <div className="space-y-2 rounded-[4px] border border-[#DEE2E6] p-3">
            <p className="text-[12px] font-semibold text-[#111827]">
              Pagos registrados ({detail.payments.length})
            </p>
            {detail.payments.length === 0 ? (
              <p className="text-[12px] text-[#6B7280]">Sin pagos registrados aún.</p>
            ) : (
              <table className="w-full border-collapse text-left text-[12px]">
                <thead>
                  <tr className="border-b border-[#DEE2E6] bg-[#F8F9FA] text-[10px] uppercase text-[#6B7280]">
                    <th className="px-2 py-1.5">Fecha</th>
                    <th className="px-2 py-1.5">Método</th>
                    <th className="px-2 py-1.5">Referencia</th>
                    <th className="px-2 py-1.5 text-right">Monto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E9ECEF]">
                  {detail.payments.map((p) => (
                    <tr key={p.id}>
                      <td className="px-2 py-1.5 font-mono text-[11px] text-[#4B5563]">
                        {formatHotelDateTime(p.receivedAt, timezone)}
                      </td>
                      <td className="px-2 py-1.5 text-[#111827]">
                        {PAYMENT_METHOD_LABELS[p.paymentMethod]}
                        {p.paymentMethodDetail ? ` (${p.paymentMethodDetail})` : ''}
                      </td>
                      <td className="px-2 py-1.5 font-mono text-[11px] text-[#4B5563]">
                        {p.reference ?? '—'}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-[#111827]">
                        {formatMoneyCents(p.amountCents, p.currencyCode)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {canRecordPayments && detail.status !== 'CANCELLED' && detail.status !== 'NO_SHOW' && (
              <form
                onSubmit={(e) => void handleRecordPayment(e)}
                className="mt-3 grid grid-cols-1 gap-2 border-t border-[#DEE2E6] pt-3 sm:grid-cols-4"
              >
                <FormField id="pay-amount" label={`Monto (${detail.currencyCode})`} required>
                  <Input
                    id="pay-amount"
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    required
                  />
                </FormField>
                <FormField id="pay-method" label="Método" required>
                  <Select
                    id="pay-method"
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {PAYMENT_METHOD_LABELS[m]}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField id="pay-ref" label="Referencia">
                  <Input
                    id="pay-ref"
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="Recibo / Auth"
                  />
                </FormField>
                <div className="flex items-end">
                  <Button type="submit" loading={acting} className="w-full">
                    Registrar pago
                  </Button>
                </div>
                {payMethod === 'OTHER' && (
                  <FormField
                    id="pay-detail"
                    label="Detalle del método"
                    required
                    className="sm:col-span-4"
                  >
                    <Input
                      id="pay-detail"
                      value={payDetail}
                      onChange={(e) => setPayDetail(e.target.value)}
                      required
                    />
                  </FormField>
                )}
              </form>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
