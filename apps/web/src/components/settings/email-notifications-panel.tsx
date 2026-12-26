'use client';

import type { EmailDeliveryDto, EmailStatusDto } from '@ghr/shared';
import { formatHotelDateTime } from '@ghr/shared';
import {
  Button,
  DataTable,
  type DataTableColumn,
  FormField,
  Input,
  Panel,
  StatusBadge,
} from '@ghr/ui';
import { type SyntheticEvent, useCallback, useEffect, useState } from 'react';
import { apiRequest } from '@/lib/http/client-api';

interface EmailNotificationsPanelProps {
  timezone: string;
}

export function EmailNotificationsPanel({ timezone }: EmailNotificationsPanelProps) {
  const [status, setStatus] = useState<EmailStatusDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [recipientEmail, setRecipientEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<EmailStatusDto>('/api/v1/email/status');
      setStatus(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el estado de email.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  async function handleSendTest(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setSending(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ delivery: EmailDeliveryDto }>('/api/v1/email/test', {
        method: 'POST',
        body: { recipientEmail },
      });
      setNotice(
        res.delivery.status === 'SENT'
          ? `Correo de prueba enviado a ${res.delivery.recipientEmail}.`
          : `Resultado: ${res.delivery.status} (${res.delivery.errorMessage ?? 'sin detalle'}).`,
      );
      setRecipientEmail('');
      await loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar el email de prueba.');
    } finally {
      setSending(false);
    }
  }

  const columns: DataTableColumn<EmailDeliveryDto>[] = [
    {
      key: 'ts',
      header: 'Fecha',
      render: (row) => (
        <span className="font-mono text-[11px] tabular-nums text-[#4B5563]">
          {formatHotelDateTime(row.createdAt, timezone)}
        </span>
      ),
    },
    { key: 'to', header: 'Destinatario', render: (row) => row.recipientEmail },
    {
      key: 'tpl',
      header: 'Plantilla',
      render: (row) => <span className="font-mono text-[11px]">{row.template}</span>,
    },
    {
      key: 'status',
      header: 'Estado',
      render: (row) => (
        <StatusBadge
          tone={row.status === 'SENT' ? 'success' : row.status === 'FAILED' ? 'danger' : 'neutral'}
        >
          {row.status === 'SENT'
            ? 'Enviado'
            : row.status === 'FAILED'
              ? 'Falló'
              : 'Omitido (sin API key)'}
        </StatusBadge>
      ),
    },
  ];

  return (
    <Panel
      title="Notificaciones por Email (Resend)"
      description="Invitaciones, recuperación de contraseña y resoluciones de solicitudes de turno."
      actions={
        status ? (
          <StatusBadge tone={status.configured ? 'success' : 'neutral'}>
            {status.configured ? `Activo (${status.provider})` : 'Modo manual (sin Resend)'}
          </StatusBadge>
        ) : undefined
      }
    >
      <div className="space-y-4">
        {notice && (
          <div
            role="status"
            className="rounded-[4px] border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-[12px] text-[#166534]"
          >
            {notice}
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
          >
            {error}
          </div>
        )}

        {status?.configured ? (
          <form
            onSubmit={(e) => {
              void handleSendTest(e);
            }}
            className="flex flex-wrap items-end gap-2"
          >
            <div className="min-w-[240px] flex-1">
              <FormField id="email-test-recipient" label="Enviar correo de prueba a" required>
                <Input
                  id="email-test-recipient"
                  type="email"
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  placeholder="tu-email@dominio.com"
                  required
                />
              </FormField>
            </div>
            <Button type="submit" loading={sending}>
              Enviar prueba
            </Button>
          </form>
        ) : (
          <p className="rounded-[4px] border border-[#DEE2E6] bg-[#F8F9FA] px-3 py-2 text-[12px] text-[#4B5563]">
            Actualmente no hay proveedor configurado. Para activar envíos automáticos, definí{' '}
            <span className="font-mono">RESEND_API_KEY</span> y{' '}
            <span className="font-mono">EMAIL_FROM</span> en las variables de entorno del servidor.
          </p>
        )}

        <DataTable
          columns={columns}
          rows={status?.recentDeliveries ?? []}
          rowKey={(row) => row.id}
          loading={loading}
          emptyTitle="Sin registros de envío"
          emptyDescription="Cada intento de correo quedará auditado aquí sin exponer tokens."
        />
      </div>
    </Panel>
  );
}
