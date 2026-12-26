import { Button, FormField, Input } from '@ghr/ui';
import { type SubmitEvent, useState } from 'react';

interface OperatorLockOverlayProps {
  operatorName: string;
  operatorEmail: string;
  reason: 'manual' | 'inactivity';
  onUnlock: (password: string) => Promise<boolean>;
  onSwitchOperator: () => Promise<void>;
}

export function OperatorLockOverlay({
  operatorName,
  operatorEmail,
  reason,
  onUnlock,
  onSwitchOperator,
}: OperatorLockOverlayProps) {
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const ok = await onUnlock(password);
      if (!ok) {
        setError('Contraseña incorrecta. Intentá nuevamente o cambiá de operador.');
      } else {
        setPassword('');
      }
    } catch {
      setError('No se pudo verificar la contraseña. Verificá tu conexión.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="operator-lock-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#F1F3F5]/95 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-[380px] rounded-[4px] border border-[#CED4DA] bg-white p-6">
        <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#B45309]">
          Terminal bloqueada
        </p>
        <h2 id="operator-lock-title" className="mt-1 text-[18px] font-semibold text-[#111827]">
          {operatorName}
        </h2>
        <p className="mt-0.5 font-mono text-[11px] text-[#6B7280]">{operatorEmail}</p>
        <p className="mt-2 text-[12px] text-[#4B5563]">
          {reason === 'inactivity'
            ? 'La sesión se bloqueó automáticamente por inactividad para resguardar datos de huéspedes.'
            : 'Bloqueo rápido de operador activo (Ctrl+L). Ingresá tu contraseña para continuar.'}
        </p>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3">
          {error && (
            <div
              role="alert"
              className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
            >
              {error}
            </div>
          )}

          <FormField id="unlock-password" label="Contraseña actual" required>
            <Input
              id="unlock-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </FormField>

          <Button type="submit" loading={submitting} className="w-full">
            Desbloquear terminal
          </Button>
        </form>

        <div className="mt-4 border-t border-[#DEE2E6] pt-3">
          <Button
            variant="secondary"
            size="sm"
            className="w-full"
            onClick={() => void onSwitchOperator()}
          >
            Cambiar de operador (cerrar sesión)
          </Button>
        </div>
      </div>
    </div>
  );
}
