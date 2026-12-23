'use client';

import { Button, FormField, Input, Modal } from '@ghr/ui';
import { type SyntheticEvent, useState } from 'react';
import { apiRequest, ClientApiError, setClientCsrfToken } from '@/lib/http/client-api';

interface StepUpModalProps {
  open: boolean;
  onClose: () => void;
  onVerified: () => void;
}

export function StepUpModal({ open, onClose, onVerified }: StepUpModalProps) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ csrfToken: string }>('/api/v1/auth/elevate', {
        method: 'POST',
        body: { password },
      });
      if (res.csrfToken) {
        setClientCsrfToken(res.csrfToken);
      }
      setPassword('');
      onVerified();
    } catch (err: unknown) {
      if (err instanceof ClientApiError) {
        setError(err.message);
      } else {
        setError('No se pudo verificar tu contraseña.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Verificación de identidad requerida"
      description="Para ejecutar esta operación sensible confirmá tu contraseña actual. La elevación rige durante 15 minutos."
      maxWidthClassName="max-w-md"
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

        <FormField id="step-up-password" label="Contraseña actual" required>
          <Input
            id="step-up-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </FormField>

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
          <Button type="submit" loading={loading}>
            Confirmar identidad
          </Button>
        </div>
      </form>
    </Modal>
  );
}
