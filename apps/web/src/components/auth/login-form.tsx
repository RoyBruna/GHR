'use client';

import { Button, FormField, Input } from '@ghr/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type SyntheticEvent, useState } from 'react';
import { apiRequest, ClientApiError, setClientCsrfToken } from '@/lib/http/client-api';

interface LoginResponse {
  csrfToken: string;
}

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<LoginResponse>('/api/v1/auth/login', {
        method: 'POST',
        body: { email, password, clientType: 'WEB' },
      });
      setClientCsrfToken(res.csrfToken);
      router.push('/dashboard');
      router.refresh();
    } catch (err: unknown) {
      if (err instanceof ClientApiError) {
        setError(err.message);
      } else {
        setError('No se pudo conectar con el servidor.');
      }
    } finally {
      setLoading(false);
    }
  }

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

      <FormField id="login-email" label="Correo electrónico" required>
        <Input
          id="login-email"
          name="email"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="usuario@hotel.com"
          required
        />
      </FormField>

      <FormField id="login-password" label="Contraseña" required>
        <Input
          id="login-password"
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </FormField>

      <Button type="submit" className="w-full" loading={loading}>
        Ingresar al sistema
      </Button>

      <div className="flex items-center justify-between border-t border-[#E9ECEF] pt-3 text-[12px]">
        <span className="text-[#6B7280]">Acceso restringido a personal autorizado</span>
        <Link
          href="/reset-password"
          className="font-medium text-[#1E3A5F] underline-offset-2 hover:underline"
        >
          Recuperar acceso
        </Link>
      </div>
    </form>
  );
}
