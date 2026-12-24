'use client';

import type { DocumentType, GuestDto } from '@ghr/shared';
import { DOCUMENT_TYPES, ERROR_CODES } from '@ghr/shared';
import { Button, FormField, Input, Modal, Select, Textarea } from '@ghr/ui';
import { type SubmitEvent, useEffect, useState } from 'react';
import { apiRequest, ClientApiError, setClientCsrfToken } from '@/lib/http/client-api';
import { DOCUMENT_TYPE_LABELS } from './guest-labels';

interface GuestFormModalProps {
  open: boolean;
  guest: GuestDto | null;
  onClose: () => void;
  onSaved: (guest: GuestDto, message: string) => void;
}

export function GuestFormModal({ open, guest, onClose, onSaved }: GuestFormModalProps) {
  const [fullName, setFullName] = useState('');
  const [documentType, setDocumentType] = useState<DocumentType>('DNI');
  const [documentNumber, setDocumentNumber] = useState('');
  const [nationality, setNationality] = useState('AR');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (guest) {
      setFullName(guest.fullName);
      setDocumentType(guest.documentType);
      setDocumentNumber(guest.documentNumber);
      setNationality(guest.nationality);
      setEmail(guest.email ?? '');
      setPhone(guest.phone ?? '');
      setNotes(guest.notes ?? '');
    } else {
      setFullName('');
      setDocumentType('DNI');
      setDocumentNumber('');
      setNationality('AR');
      setEmail('');
      setPhone('');
      setNotes('');
    }
  }, [open, guest]);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = {
        fullName,
        documentType,
        documentNumber,
        nationality: nationality.trim().toUpperCase(),
        email: email.trim() || null,
        phone: phone.trim() || null,
        notes: notes.trim() || null,
      };
      if (guest) {
        const res = await apiRequest<{ guest: GuestDto }>(`/api/v1/guests/${guest.id}`, {
          method: 'PATCH',
          body: payload,
        });
        onSaved(res.guest, `Huésped ${res.guest.fullName} actualizado.`);
      } else {
        const res = await apiRequest<{ guest: GuestDto }>('/api/v1/guests', {
          method: 'POST',
          body: payload,
        });
        onSaved(res.guest, `Huésped ${res.guest.fullName} registrado.`);
      }
      onClose();
    } catch (err: unknown) {
      setError(err instanceof ClientApiError ? err.message : 'No se pudo guardar el huésped.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      title={guest ? 'Editar huésped' : 'Registrar huésped'}
      description="No se almacenan números de tarjeta ni datos bancarios sensibles."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" form="guest-form" loading={saving}>
            {guest ? 'Guardar cambios' : 'Registrar'}
          </Button>
        </>
      }
    >
      <form id="guest-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
        {error && (
          <div
            role="alert"
            className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
          >
            {error}
          </div>
        )}
        <FormField id="guest-name" label="Nombre completo" required>
          <Input
            id="guest-name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
          />
        </FormField>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <FormField id="guest-doc-type" label="Tipo doc." required>
            <Select
              id="guest-doc-type"
              value={documentType}
              onChange={(e) => setDocumentType(e.target.value as DocumentType)}
            >
              {DOCUMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {DOCUMENT_TYPE_LABELS[t]}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField id="guest-doc-num" label="Documento / Pasaporte" required>
            <Input
              id="guest-doc-num"
              value={documentNumber}
              onChange={(e) => setDocumentNumber(e.target.value)}
              required
            />
          </FormField>
          <FormField id="guest-nat" label="Nacionalidad (ISO-2)" required>
            <Input
              id="guest-nat"
              value={nationality}
              onChange={(e) => setNationality(e.target.value.toUpperCase())}
              maxLength={2}
              placeholder="AR"
              required
            />
          </FormField>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField id="guest-email" label="Correo electrónico">
            <Input
              id="guest-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </FormField>
          <FormField id="guest-phone" label="Teléfono">
            <Input id="guest-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </FormField>
        </div>
        <FormField id="guest-notes" label="Observaciones">
          <Textarea id="guest-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </FormField>
      </form>
    </Modal>
  );
}

interface AnonymizeGuestModalProps {
  open: boolean;
  guest: GuestDto | null;
  onClose: () => void;
  onAnonymized: (message: string) => void;
}

export function AnonymizeGuestModal({
  open,
  guest,
  onClose,
  onAnonymized,
}: AnonymizeGuestModalProps) {
  const [reason, setReason] = useState('');
  const [phrase, setPhrase] = useState('');
  const [stepUpPassword, setStepUpPassword] = useState('');
  const [needsStepUp, setNeedsStepUp] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setReason('');
    setPhrase('');
    setStepUpPassword('');
    setNeedsStepUp(false);
    setError(null);
  }, [open, guest]);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!guest) return;
    setSaving(true);
    setError(null);
    try {
      if (needsStepUp && stepUpPassword) {
        const elev = await apiRequest<{ csrfToken: string }>('/api/v1/auth/elevate', {
          method: 'POST',
          body: { password: stepUpPassword },
        });
        setClientCsrfToken(elev.csrfToken);
        setNeedsStepUp(false);
      }

      await apiRequest(`/api/v1/guests/${guest.id}/anonymize`, {
        method: 'POST',
        body: { reason, confirmationPhrase: phrase },
      });
      onAnonymized(
        'Datos personales anonimizados. Se conservaron las métricas históricas de ocupación e ingresos.',
      );
      onClose();
    } catch (err: unknown) {
      if (err instanceof ClientApiError && err.code === ERROR_CODES.STEP_UP_REQUIRED) {
        setNeedsStepUp(true);
        setError('Confirmá tu contraseña actual para autorizar esta acción irreversible.');
      } else {
        setError(
          err instanceof ClientApiError ? err.message : 'No se pudo anonimizar el registro.',
        );
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      title="Anonimizar datos personales (Derecho al olvido)"
      description={
        guest
          ? `Se eliminará irreversiblemente el nombre, documento, correo y teléfono de ${guest.fullName}.`
          : undefined
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="anonymize-guest-form"
            variant="danger"
            loading={saving}
            disabled={phrase !== 'ANONIMIZAR'}
          >
            Anonimizar irreversiblemente
          </Button>
        </>
      }
    >
      <form id="anonymize-guest-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
        {error && (
          <div
            role="alert"
            className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
          >
            {error}
          </div>
        )}
        <FormField
          id="anon-reason"
          label="Motivo de la anonimización (mín. 10 caracteres)"
          required
        >
          <Textarea
            id="anon-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
          />
        </FormField>
        <FormField id="anon-phrase" label='Escribí "ANONIMIZAR" para confirmar' required>
          <Input
            id="anon-phrase"
            value={phrase}
            onChange={(e) => setPhrase(e.target.value)}
            placeholder="ANONIMIZAR"
            required
          />
        </FormField>
        {needsStepUp && (
          <FormField
            id="anon-password"
            label="Contraseña actual (verificación de seguridad)"
            required
          >
            <Input
              id="anon-password"
              type="password"
              value={stepUpPassword}
              onChange={(e) => setStepUpPassword(e.target.value)}
              required
            />
          </FormField>
        )}
      </form>
    </Modal>
  );
}
