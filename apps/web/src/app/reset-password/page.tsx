'use client';

import { Button, FormField, Input } from '@ghr/ui';
import Link from 'next/link';
import { type SyntheticEvent, useState } from 'react';
import { apiRequest, ClientApiError } from '@/lib/http/client-api';

export default function RequestPasswordResetPage() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/v1/auth/password-reset/request', {
        method: 'POST',
        body: { email },
      });
      setMessage(res.message);
    } catch (err: unknown) {
      if (err instanceof ClientApiError) {
        setError(err.message);
      } else {
        setError('No se pudo enviar la solicitud.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F8F9FA] px-4 py-10">
      <div className="w-full max-w-[400px] rounded-[4px] border border-[#DEE2E6] bg-white p-6">
        <div className="mb-5 border-b border-[#E9ECEF] pb-4">
          <p className="font-mono text-[12px] font-bold tracking-wider text-[#1E3A5F]">GHR</p>
          <h1 className="mt-1 text-[18px] font-semibold text-[#111827]">Recuperar contraseña</h1>
          <p className="mt-0.5 text-[12px] text-[#6B7280]">
            Ingresá tu correo corporativo o solicitá un enlace de un solo uso a administración.
          </p>
        </div>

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

          {message && (
            <div
              role="status"
              className="rounded-[4px] border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2 text-[12px] text-[#1D4ED8]"
            >
              {message}
            </div>
          )}

          <FormField id="reset-email" label="Correo electrónico" required>
            <Input
              id="reset-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="usuario@hotel.com"
              required
            />
          </FormField>

          <Button type="submit" className="w-full" loading={loading}>
            Solicitar recuperación
          </Button>

          <div className="border-t border-[#E9ECEF] pt-3 text-center text-[12px]">
            <Link
              href="/login"
              className="font-medium text-[#1E3A5F] underline-offset-2 hover:underline"
            >
              Volver al inicio de sesión
            </Link>
          </div>
        </form>
      </div>
    </main>
  );
}
