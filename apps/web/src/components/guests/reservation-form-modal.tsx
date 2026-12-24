'use client';

import type { DocumentType, GuestDto, PaginatedResult, PaymentMethod, RoomDto } from '@ghr/shared';
import { DOCUMENT_TYPES, PAYMENT_METHODS, shiftDateOnly } from '@ghr/shared';
import { Button, FormField, Input, Modal, Select, Textarea } from '@ghr/ui';
import { type SubmitEvent, useEffect, useState } from 'react';
import { apiRequest, ClientApiError } from '@/lib/http/client-api';
import { DOCUMENT_TYPE_LABELS, PAYMENT_METHOD_LABELS, ROOM_TYPE_LABELS } from './guest-labels';

interface ReservationFormModalProps {
  open: boolean;
  rooms: RoomDto[];
  todayDate: string;
  currencyCode: string;
  canRecordPayments: boolean;
  onClose: () => void;
  onCreated: (message: string) => void;
}

function parseMoneyToCents(raw: string): number {
  const normalized = raw.replace(',', '.').trim();
  if (!normalized) return 0;
  const num = Number.parseFloat(normalized);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100);
}

export function ReservationFormModal({
  open,
  rooms,
  todayDate,
  currencyCode,
  canRecordPayments,
  onClose,
  onCreated,
}: ReservationFormModalProps) {
  const [guests, setGuests] = useState<GuestDto[]>([]);
  const [guestMode, setGuestMode] = useState<'existing' | 'new'>('existing');
  const [guestId, setGuestId] = useState('');

  const [newGuestName, setNewGuestName] = useState('');
  const [newGuestDocType, setNewGuestDocType] = useState<DocumentType>('DNI');
  const [newGuestDocNum, setNewGuestDocNum] = useState('');
  const [newGuestNationality, setNewGuestNationality] = useState('AR');
  const [newGuestPhone, setNewGuestPhone] = useState('');

  const [roomId, setRoomId] = useState('');
  const [checkInDate, setCheckInDate] = useState(todayDate);
  const [checkOutDate, setCheckOutDate] = useState(shiftDateOnly(todayDate, 1));
  const [guestsCount, setGuestsCount] = useState('1');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('TRANSFER');
  const [paymentMethodDetail, setPaymentMethodDetail] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [initialPayment, setInitialPayment] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [notes, setNotes] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setCheckInDate(todayDate);
    setCheckOutDate(shiftDateOnly(todayDate, 1));
    setGuestsCount('1');
    setTotalAmount('');
    setInitialPayment('');
    setPaymentReference('');
    setPaymentMethodDetail('');
    setNotes('');
    setGuestMode('existing');

    const availableRoom = rooms.find((r) => r.status !== 'MAINTENANCE');
    setRoomId(availableRoom?.id ?? '');

    void apiRequest<PaginatedResult<GuestDto>>('/api/v1/guests?page=1&pageSize=100')
      .then((res) => {
        setGuests(res.items);
        if (res.items[0]) {
          setGuestId(res.items[0].id);
        } else {
          setGuestMode('new');
        }
      })
      .catch(() => {
        setGuests([]);
      });
  }, [open, rooms, todayDate]);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      let resolvedGuestId = guestId;
      if (guestMode === 'new') {
        const createdGuest = await apiRequest<{ guest: GuestDto }>('/api/v1/guests', {
          method: 'POST',
          body: {
            fullName: newGuestName,
            documentType: newGuestDocType,
            documentNumber: newGuestDocNum,
            nationality: newGuestNationality.trim().toUpperCase(),
            phone: newGuestPhone.trim() || null,
          },
        });
        resolvedGuestId = createdGuest.guest.id;
      }

      const totalAmountCents = parseMoneyToCents(totalAmount);
      const initialPaymentCents = canRecordPayments ? parseMoneyToCents(initialPayment) : 0;

      await apiRequest('/api/v1/reservations', {
        method: 'POST',
        idempotencyKey: globalThis.crypto.randomUUID(),
        body: {
          guestId: resolvedGuestId,
          roomId,
          checkInDate,
          checkOutDate,
          guestsCount: Number.parseInt(guestsCount, 10),
          paymentMethod,
          paymentMethodDetail: paymentMethod === 'OTHER' ? paymentMethodDetail.trim() : null,
          totalAmountCents,
          initialPaymentCents,
          currencyCode,
          paymentReference: paymentReference.trim() || null,
          notes: notes.trim() || null,
        },
      });

      onCreated('Reserva registrada correctamente.');
      onClose();
    } catch (err: unknown) {
      setError(err instanceof ClientApiError ? err.message : 'No se pudo crear la reserva.');
    } finally {
      setSaving(false);
    }
  }

  const eligibleRooms = rooms.filter((r) => r.status !== 'MAINTENANCE');

  return (
    <Modal
      open={open}
      title="Nueva reserva"
      description="La disponibilidad se valida transaccionalmente contra overbooking en PostgreSQL."
      onClose={onClose}
      maxWidthClassName="max-w-2xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" form="reservation-form" loading={saving}>
            Confirmar reserva
          </Button>
        </>
      }
    >
      <form id="reservation-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
          >
            {error}
          </div>
        )}

        <div className="space-y-2 rounded-[4px] border border-[#DEE2E6] bg-[#F8F9FA] p-3">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-[#111827]">Huésped titular</span>
            <div className="flex gap-1">
              <Button
                type="button"
                size="sm"
                variant={guestMode === 'existing' ? 'primary' : 'secondary'}
                onClick={() => setGuestMode('existing')}
              >
                Existente
              </Button>
              <Button
                type="button"
                size="sm"
                variant={guestMode === 'new' ? 'primary' : 'secondary'}
                onClick={() => setGuestMode('new')}
              >
                Nuevo huésped
              </Button>
            </div>
          </div>

          {guestMode === 'existing' ? (
            <FormField id="res-guest" label="Seleccionar huésped" required>
              <Select
                id="res-guest"
                value={guestId}
                onChange={(e) => setGuestId(e.target.value)}
                required
              >
                <option value="">Elegí un huésped...</option>
                {guests.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.fullName} — {g.documentType} {g.documentNumber} ({g.nationality})
                  </option>
                ))}
              </Select>
            </FormField>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField
                id="new-guest-name"
                label="Nombre completo"
                required
                className="sm:col-span-2"
              >
                <Input
                  id="new-guest-name"
                  value={newGuestName}
                  onChange={(e) => setNewGuestName(e.target.value)}
                  required
                />
              </FormField>
              <FormField id="new-guest-doc-type" label="Tipo doc." required>
                <Select
                  id="new-guest-doc-type"
                  value={newGuestDocType}
                  onChange={(e) => setNewGuestDocType(e.target.value as DocumentType)}
                >
                  {DOCUMENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {DOCUMENT_TYPE_LABELS[t]}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField id="new-guest-doc-num" label="Documento / Pasaporte" required>
                <Input
                  id="new-guest-doc-num"
                  value={newGuestDocNum}
                  onChange={(e) => setNewGuestDocNum(e.target.value)}
                  required
                />
              </FormField>
              <FormField id="new-guest-nat" label="Nacionalidad (ISO-2)" required>
                <Input
                  id="new-guest-nat"
                  maxLength={2}
                  value={newGuestNationality}
                  onChange={(e) => setNewGuestNationality(e.target.value.toUpperCase())}
                  required
                />
              </FormField>
              <FormField id="new-guest-phone" label="Teléfono">
                <Input
                  id="new-guest-phone"
                  value={newGuestPhone}
                  onChange={(e) => setNewGuestPhone(e.target.value)}
                />
              </FormField>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField id="res-room" label="Habitación" required>
            <Select
              id="res-room"
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
              required
            >
              <option value="">Elegí una habitación...</option>
              {eligibleRooms.map((r) => (
                <option key={r.id} value={r.id}>
                  Hab. {r.roomNumber} · {ROOM_TYPE_LABELS[r.roomType]} (máx. {r.maxCapacity} pers.)
                </option>
              ))}
            </Select>
          </FormField>
          <FormField id="res-guests-count" label="Cantidad de personas" required>
            <Input
              id="res-guests-count"
              type="number"
              min={1}
              max={12}
              value={guestsCount}
              onChange={(e) => setGuestsCount(e.target.value)}
              required
            />
          </FormField>
          <FormField id="res-checkin" label="Fecha check-in" required>
            <Input
              id="res-checkin"
              type="date"
              value={checkInDate}
              onChange={(e) => setCheckInDate(e.target.value)}
              required
            />
          </FormField>
          <FormField id="res-checkout" label="Fecha check-out" required>
            <Input
              id="res-checkout"
              type="date"
              value={checkOutDate}
              onChange={(e) => setCheckOutDate(e.target.value)}
              required
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <FormField id="res-method" label="Método de pago" required>
            <Select
              id="res-method"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_LABELS[m]}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField id="res-total" label={`Total (${currencyCode})`} required>
            <Input
              id="res-total"
              type="number"
              step="0.01"
              min="0"
              value={totalAmount}
              onChange={(e) => setTotalAmount(e.target.value)}
              placeholder="0.00"
              required
            />
          </FormField>
          {canRecordPayments && (
            <FormField id="res-initial-pay" label={`Pago inicial (${currencyCode})`}>
              <Input
                id="res-initial-pay"
                type="number"
                step="0.01"
                min="0"
                value={initialPayment}
                onChange={(e) => setInitialPayment(e.target.value)}
                placeholder="0.00"
              />
            </FormField>
          )}
        </div>

        {paymentMethod === 'OTHER' && (
          <FormField id="res-method-detail" label="Detalle método de pago" required>
            <Input
              id="res-method-detail"
              value={paymentMethodDetail}
              onChange={(e) => setPaymentMethodDetail(e.target.value)}
              required
            />
          </FormField>
        )}

        <FormField
          id="res-ref"
          label="Referencia de pago"
          hint="Nunca ingreses el número completo de tarjeta."
        >
          <Input
            id="res-ref"
            value={paymentReference}
            onChange={(e) => setPaymentReference(e.target.value)}
            placeholder="Ej. TRF-12345 / Auth 8891"
          />
        </FormField>

        <FormField id="res-notes" label="Notas de la reserva">
          <Textarea id="res-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </FormField>
      </form>
    </Modal>
  );
}
