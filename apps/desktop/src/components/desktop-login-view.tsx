import { Button, FormField, Input } from '@ghr/ui';
import { type SubmitEvent, useState } from 'react';
import type { TerminalConfig } from '../lib/desktop-logic';

interface DesktopLoginViewProps {
  config: TerminalConfig;
  error: string | null;
  submitting: boolean;
  onLogin: (email: string, password: string) => Promise<void>;
  onOpenConfig: () => void;
}

export function DesktopLoginView({
  config,
  error,
  submitting,
  onLogin,
  onOpenConfig,
}: DesktopLoginViewProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    await onLogin(email.trim(), password);
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F8F9FA] p-4">
      <div className="w-full max-w-[380px] rounded-[4px] border border-[#DEE2E6] bg-white p-6">
        <div className="border-b border-[#DEE2E6] pb-4">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#1E3A5F]">
            GHR Recepción
          </p>
          <h1 className="mt-1 text-[20px] font-semibold tracking-tight text-[#111827]">
            Terminal de escritorio
          </h1>
          <p className="mt-1 text-[12px] text-[#4B5563]">
            Ingresá con tu cuenta autorizada de recepción, jefatura o administración.
          </p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
            >
              {error}
            </div>
          )}

          <FormField id="desk-email" label="Correo electrónico" required>
            <Input
              id="desk-email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="recepcion@tu-hotel.com"
              required
            />
          </FormField>

          <FormField id="desk-password" label="Contraseña" required>
            <Input
              id="desk-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </FormField>

          <Button type="submit" loading={submitting} className="w-full">
            Iniciar turno en terminal
          </Button>
        </form>

        <div className="mt-5 flex items-center justify-between border-t border-[#DEE2E6] pt-3 text-[11px] text-[#6B7280]">
          <div className="min-w-0 pr-2">
            <p className="truncate font-mono text-[#374151]">{config.apiBaseUrl}</p>
            <p className="truncate">{config.deviceName}</p>
          </div>
          <Button variant="ghost" size="sm" onClick={onOpenConfig}>
            Configurar
          </Button>
        </div>
      </div>
    </main>
  );
}
