'use client';

import type { RoomDto, RoomStatus, RoomType } from '@ghr/shared';
import { ROOM_STATUSES, ROOM_TYPES } from '@ghr/shared';
import { Button, FormField, Input, Modal, Select, Textarea } from '@ghr/ui';
import { type SubmitEvent, useEffect, useState } from 'react';
import { apiRequest, ClientApiError } from '@/lib/http/client-api';
import { ROOM_STATUS_LABELS, ROOM_TYPE_LABELS } from './guest-labels';

interface RoomFormModalProps {
  open: boolean;
  room: RoomDto | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export function RoomFormModal({ open, room, onClose, onSaved }: RoomFormModalProps) {
  const [roomNumber, setRoomNumber] = useState('');
  const [floorOrWing, setFloorOrWing] = useState('Piso 1');
  const [roomType, setRoomType] = useState<RoomType>('DOUBLE');
  const [maxCapacity, setMaxCapacity] = useState('2');
  const [status, setStatus] = useState<RoomStatus>('AVAILABLE');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (room) {
      setRoomNumber(room.roomNumber);
      setFloorOrWing(room.floorOrWing);
      setRoomType(room.roomType);
      setMaxCapacity(String(room.maxCapacity));
      setStatus(room.status);
      setNotes(room.notes ?? '');
    } else {
      setRoomNumber('');
      setFloorOrWing('Piso 1');
      setRoomType('DOUBLE');
      setMaxCapacity('2');
      setStatus('AVAILABLE');
      setNotes('');
    }
  }, [open, room]);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const cap = Number.parseInt(maxCapacity, 10);
      if (room) {
        await apiRequest(`/api/v1/rooms/${room.id}`, {
          method: 'PATCH',
          body: {
            roomNumber,
            floorOrWing,
            roomType,
            maxCapacity: cap,
            notes: notes.trim() || null,
            expectedVersion: room.version,
          },
        });
        onSaved(`Habitación ${roomNumber} actualizada.`);
      } else {
        await apiRequest('/api/v1/rooms', {
          method: 'POST',
          body: {
            roomNumber,
            floorOrWing,
            roomType,
            maxCapacity: cap,
            status,
            notes: notes.trim() || null,
          },
        });
        onSaved(`Habitación ${roomNumber} creada.`);
      }
      onClose();
    } catch (err: unknown) {
      setError(err instanceof ClientApiError ? err.message : 'No se pudo guardar la habitación.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      title={room ? `Editar habitación ${room.roomNumber}` : 'Nueva habitación'}
      description="Definí identificación, tipología y capacidad máxima permitida."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" form="room-form" loading={saving}>
            {room ? 'Guardar cambios' : 'Crear habitación'}
          </Button>
        </>
      }
    >
      <form id="room-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
        {error && (
          <div
            role="alert"
            className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
          >
            {error}
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField id="room-number" label="Número" required>
            <Input
              id="room-number"
              value={roomNumber}
              onChange={(e) => setRoomNumber(e.target.value)}
              placeholder="Ej. 205"
              required
            />
          </FormField>
          <FormField id="room-floor" label="Piso / Ala" required>
            <Input
              id="room-floor"
              value={floorOrWing}
              onChange={(e) => setFloorOrWing(e.target.value)}
              placeholder="Ej. Piso 2"
              required
            />
          </FormField>
          <FormField id="room-type" label="Tipo" required>
            <Select
              id="room-type"
              value={roomType}
              onChange={(e) => setRoomType(e.target.value as RoomType)}
            >
              {ROOM_TYPES.map((t) => (
                <option key={t} value={t}>
                  {ROOM_TYPE_LABELS[t]}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField id="room-cap" label="Capacidad máxima" required>
            <Input
              id="room-cap"
              type="number"
              min={1}
              max={12}
              value={maxCapacity}
              onChange={(e) => setMaxCapacity(e.target.value)}
              required
            />
          </FormField>
        </div>
        {!room && (
          <FormField id="room-status" label="Estado inicial">
            <Select
              id="room-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as RoomStatus)}
            >
              {ROOM_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {ROOM_STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
          </FormField>
        )}
        <FormField id="room-notes" label="Notas operativas">
          <Textarea
            id="room-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Observaciones de equipamiento o mantenimiento..."
          />
        </FormField>
      </form>
    </Modal>
  );
}
