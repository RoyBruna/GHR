import { Button, FormField, Input, Modal } from '@ghr/ui';
import { type SubmitEvent, useEffect, useState } from 'react';
import { type TerminalConfig, validateTerminalConfigInput } from '../lib/desktop-logic';

interface ServerConfigModalProps {
  open: boolean;
  config: TerminalConfig;
  allowLocalHttp: boolean;
  onClose: () => void;
  onSave: (next: TerminalConfig) => Promise<void>;
}

export function ServerConfigModal({
  open,
  config,
  allowLocalHttp,
  onClose,
  onSave,
}: ServerConfigModalProps) {
  const [apiBaseUrl, setApiBaseUrl] = useState(config.apiBaseUrl);
  const [deviceName, setDeviceName] = useState(config.deviceName);
  const [autoLockMinutes, setAutoLockMinutes] = useState(String(config.autoLockMinutes));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setApiBaseUrl(config.apiBaseUrl);
    setDeviceName(config.deviceName);
    setAutoLockMinutes(String(config.autoLockMinutes));
    setError(null);
  }, [open, config]);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const checked = validateTerminalConfigInput(
      {
        apiBaseUrl,
        deviceName,
        autoLockMinutes: Number.parseInt(autoLockMinutes, 10),
      },
      allowLocalHttp,
    );
    if (!checked.valid || !checked.normalized) {
      setError(checked.error ?? 'Configuración inválida.');
      return;
    }

    setSaving(true);
    try {
      await onSave(checked.normalized);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la configuración.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      title="Configuración de terminal"
      description="Este equipo se conecta exclusivamente por HTTPS a la API de GHR (nunca directo a la base de datos)."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" form="desktop-server-config-form" loading={saving}>
            Guardar configuración
          </Button>
        </>
      }
    >
      <form
        id="desktop-server-config-form"
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-3"
      >
        {error && (
          <div
            role="alert"
            className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
          >
            {error}
          </div>
        )}

        <FormField
          id="cfg-api-url"
          label="URL de la API GHR"
          required
          hint={
            allowLocalHttp
              ? 'Usá https://tu-hotel.vercel.app (o http://localhost:3000 en desarrollo).'
              : 'Requiere HTTPS obligatorio (ej. https://tu-hotel.vercel.app).'
          }
        >
          <Input
            id="cfg-api-url"
            type="url"
            value={apiBaseUrl}
            onChange={(e) => setApiBaseUrl(e.target.value)}
            placeholder="https://ghr.ejemplo.com"
            required
          />
        </FormField>

        <FormField
          id="cfg-device-name"
          label="Nombre del puesto"
          required
          hint="Identificador visible en el registro de auditoría de sesiones."
        >
          <Input
            id="cfg-device-name"
            value={deviceName}
            onChange={(e) => setDeviceName(e.target.value)}
            placeholder="Recepción Principal"
            required
          />
        </FormField>

        <FormField
          id="cfg-autolock"
          label="Bloqueo automático por inactividad (minutos)"
          required
          hint="Entre 5 y 60 minutos para proteger terminales compartidas."
        >
          <Input
            id="cfg-autolock"
            type="number"
            min={5}
            max={60}
            value={autoLockMinutes}
            onChange={(e) => setAutoLockMinutes(e.target.value)}
            required
          />
        </FormField>
      </form>
    </Modal>
  );
}
