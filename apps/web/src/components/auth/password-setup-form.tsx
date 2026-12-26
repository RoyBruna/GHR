'use client';

import { validatePasswordPolicy } from '@ghr/shared';
import { Button, FormField, Input } from '@ghr/ui';
import Link from 'next/link';
import { type SyntheticEvent, useMemo, useState } from 'react';
import { apiRequest, ClientApiError } from '@/lib/http/client-api';

interface PasswordSetupFormProps {
  token: string;
  mode: 'invite' | 'reset';
}

export function PasswordSetupForm({ token, mode }: PasswordSetupFormProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  const policyCheck = useMemo(() => validatePasswordPolicy(password), [password]);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (password !== confirmPassword) {
      setError('Las contraseñas no coinciden.');
      return;
    }
    if (!policyCheck.valid) {
      setError(policyCheck.violations[0] ?? 'La contraseña no cumple los requisitos.');
      return;
    }

    setLoading(true);
    try {
      const endpoint =
        mode === 'invite'
          ? '/api/v1/auth/invitations/accept'
          : '/api/v1/auth/password-reset/confirm';

      await apiRequest(endpoint, {
        method: 'POST',
        body: { token, password },
      });
      setSuccess(true);
    } catch (err: unknown) {
      if (err instanceof ClientApiError) {
        setError(err.message);
      } else {
        setError('Error al procesar la solicitud.');
      }
    } finally {
      setLoading(false);
    }
  }

  if (success) {
    return (
      <div className="space-y-4">
        <div
          role="status"
          className="rounded-[4px] border border-[#BBF7D0] bg-[#F0FDF4] p-3 text-[13px] text-[#15803D]"
        >
          {mode === 'invite'
            ? 'Tu cuenta fue activada correctamente. Ya podés iniciar sesión con tu nueva contraseña.'
            : 'Tu contraseña se actualizó y se cerraron todas las sesiones previas.'}
        </div>
        <Link
          href="/login"
          className="inline-flex h-9 w-full items-center justify-center rounded-[4px] bg-[#1E3A5F] px-3.5 text-[13px] font-medium text-white hover:bg-[#162C47]"
        >
          Ir al inicio de sesión
        </Link>
      </div>
    );
  }

  const rules = [
    { label: 'Mínimo 12 caracteres', ok: password.length >= 12 },
    { label: 'Al menos una mayúscula (A-Z)', ok: /[A-Z]/.test(password) },
    { label: 'Al menos una minúscula (a-z)', ok: /[a-z]/.test(password) },
    { label: 'Al menos un número (0-9)', ok: /[0-9]/.test(password) },
    { label: 'Al menos un símbolo (!@#$...)', ok: /[^A-Za-z0-9\s]/.test(password) },
  ];

  return (
    <form
      onSubmit={(e) => {
        void handleSubmit(e);
      }}
      className="space-y-4"
      noValidate
    >
      {error && (
        <div
          role="alert"
          className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
        >
          {error}
        </div>
      )}

      <FormField id="setup-password" label="Nueva contraseña" required>
        <Input
          id="setup-password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </FormField>

      <FormField id="setup-password-confirm" label="Confirmar contraseña" required>
        <Input
          id="setup-password-confirm"
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          required
        />
      </FormField>

      <div className="rounded-[4px] border border-[#DEE2E6] bg-[#F8F9FA] p-3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#4B5563]">
          Requisitos de seguridad
        </p>
        <ul className="mt-1.5 space-y-1 text-[12px]">
          {rules.map((rule) => (
            <li key={rule.label} className={rule.ok ? 'text-[#15803D]' : 'text-[#6B7280]'}>
              {rule.ok ? '✓ ' : '· '}
              {rule.label}
            </li>
          ))}
        </ul>
      </div>

      <Button type="submit" className="w-full" loading={loading}>
        {mode === 'invite' ? 'Activar cuenta' : 'Guardar nueva contraseña'}
      </Button>
    </form>
  );
}
