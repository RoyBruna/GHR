'use client';

import type { DateFormatOption, HotelSettingsDto, WorkAreaDto } from '@ghr/shared';
import { Button, FormField, Input, Modal, Panel, Select, StatusBadge } from '@ghr/ui';
import { type SyntheticEvent, useState } from 'react';
import { StepUpModal } from '@/components/auth/step-up-modal';
import { apiRequest, ClientApiError } from '@/lib/http/client-api';

interface SettingsManagementProps {
  initialSettings: HotelSettingsDto;
  initialAreas: WorkAreaDto[];
}

export function SettingsManagement({ initialSettings, initialAreas }: SettingsManagementProps) {
  const [settings, setSettings] = useState<HotelSettingsDto>(initialSettings);
  const [areas, setAreas] = useState<WorkAreaDto[]>(initialAreas);

  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState<string | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  const [areaModalOpen, setAreaModalOpen] = useState(false);
  const [areaCode, setAreaCode] = useState('');
  const [areaName, setAreaName] = useState('');
  const [areaColor, setAreaColor] = useState('#1E3A5F');
  const [areaFrontDesk, setAreaFrontDesk] = useState(false);
  const [savingArea, setSavingArea] = useState(false);
  const [areaError, setAreaError] = useState<string | null>(null);

  const [stepUpOpen, setStepUpOpen] = useState(false);
  const [pendingRetry, setPendingRetry] = useState<(() => void) | null>(null);

  async function saveHotelSettings() {
    setSettingsMessage(null);
    setSettingsError(null);
    setSavingSettings(true);
    try {
      const res = await apiRequest<{ settings: HotelSettingsDto }>('/api/v1/settings', {
        method: 'PATCH',
        body: {
          name: settings.name,
          address: settings.address,
          maxGuestCapacity: settings.maxGuestCapacity,
          totalRooms: settings.totalRooms,
          timezone: settings.timezone,
          dateFormat: settings.dateFormat,
          currencyCode: settings.currencyCode,
          allowEmployeeAreaRosterView: settings.allowEmployeeAreaRosterView,
          maxWeeklyHours: settings.maxWeeklyHours,
          minRestHoursBetweenShifts: settings.minRestHoursBetweenShifts,
          maxConsecutiveWorkDays: settings.maxConsecutiveWorkDays,
          guestDataRetentionDays: settings.guestDataRetentionDays,
          expectedVersion: settings.version,
        },
      });
      setSettings(res.settings);
      setSettingsMessage('Configuración del establecimiento guardada correctamente.');
    } catch (err: unknown) {
      if (err instanceof ClientApiError && err.code === 'STEP_UP_REQUIRED') {
        setPendingRetry(() => () => {
          void saveHotelSettings();
        });
        setStepUpOpen(true);
        return;
      }
      setSettingsError(
        err instanceof ClientApiError ? err.message : 'No se pudo guardar la configuración.',
      );
    } finally {
      setSavingSettings(false);
    }
  }

  async function createArea() {
    setAreaError(null);
    setSavingArea(true);
    try {
      const res = await apiRequest<{ area: WorkAreaDto }>('/api/v1/areas', {
        method: 'POST',
        body: {
          code: areaCode,
          name: areaName,
          colorHex: areaColor,
          isFrontDesk: areaFrontDesk,
          displayOrder: areas.length + 1,
        },
      });
      setAreas((prev) => [...prev, res.area]);
      setAreaModalOpen(false);
      setAreaCode('');
      setAreaName('');
      setAreaColor('#1E3A5F');
      setAreaFrontDesk(false);
    } catch (err: unknown) {
      setAreaError(err instanceof ClientApiError ? err.message : 'No se pudo crear el área.');
    } finally {
      setSavingArea(false);
    }
  }

  async function toggleAreaActive(area: WorkAreaDto) {
    try {
      const res = await apiRequest<{ area: WorkAreaDto }>(`/api/v1/areas/${area.id}`, {
        method: 'PATCH',
        body: { isActive: !area.isActive },
      });
      setAreas((prev) => prev.map((a) => (a.id === area.id ? res.area : a)));
    } catch (err: unknown) {
      setSettingsError(
        err instanceof ClientApiError ? err.message : 'Error al actualizar el área.',
      );
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[20px] font-semibold tracking-tight text-[#111827]">
          Configuración del establecimiento
        </h1>
        <p className="text-[13px] text-[#4B5563]">
          Parámetros operativos, zona horaria, reglas laborales del roster y áreas de trabajo.
        </p>
      </div>

      <Panel title="Datos generales y parámetros operativos">
        <form
          onSubmit={(e: SyntheticEvent<HTMLFormElement>) => {
            e.preventDefault();
            void saveHotelSettings();
          }}
          className="space-y-4"
        >
          {settingsError && (
            <div
              role="alert"
              className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
            >
              {settingsError}
            </div>
          )}
          {settingsMessage && (
            <div
              role="status"
              className="rounded-[4px] border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-[12px] text-[#15803D]"
            >
              {settingsMessage}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <FormField id="hotel-name" label="Nombre del establecimiento" required>
              <Input
                id="hotel-name"
                value={settings.name}
                onChange={(e) => setSettings({ ...settings, name: e.target.value })}
                required
              />
            </FormField>
            <FormField id="hotel-address" label="Dirección" required>
              <Input
                id="hotel-address"
                value={settings.address}
                onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                required
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <FormField id="hotel-rooms" label="Cantidad de habitaciones" required>
              <Input
                id="hotel-rooms"
                type="number"
                min={1}
                value={settings.totalRooms}
                onChange={(e) => setSettings({ ...settings, totalRooms: Number(e.target.value) })}
                required
              />
            </FormField>
            <FormField id="hotel-capacity" label="Capacidad máxima de huéspedes" required>
              <Input
                id="hotel-capacity"
                type="number"
                min={1}
                value={settings.maxGuestCapacity}
                onChange={(e) =>
                  setSettings({ ...settings, maxGuestCapacity: Number(e.target.value) })
                }
                required
              />
            </FormField>
            <FormField id="hotel-tz" label="Zona horaria (IANA)" required>
              <Input
                id="hotel-tz"
                value={settings.timezone}
                onChange={(e) => setSettings({ ...settings, timezone: e.target.value })}
                required
              />
            </FormField>
            <FormField id="hotel-currency" label="Moneda (ISO 4217)" required>
              <Input
                id="hotel-currency"
                maxLength={3}
                value={settings.currencyCode}
                onChange={(e) =>
                  setSettings({ ...settings, currencyCode: e.target.value.toUpperCase() })
                }
                required
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <FormField id="hotel-date-format" label="Formato de fecha">
              <Select
                id="hotel-date-format"
                value={settings.dateFormat}
                onChange={(e) =>
                  setSettings({ ...settings, dateFormat: e.target.value as DateFormatOption })
                }
              >
                <option value="dd/MM/yyyy">dd/MM/yyyy</option>
                <option value="MM/dd/yyyy">MM/dd/yyyy</option>
                <option value="yyyy-MM-dd">yyyy-MM-dd</option>
              </Select>
            </FormField>
            <FormField id="hotel-weekly-hours" label="Máx. horas semanales (roster)">
              <Input
                id="hotel-weekly-hours"
                type="number"
                min={20}
                max={80}
                value={settings.maxWeeklyHours}
                onChange={(e) =>
                  setSettings({ ...settings, maxWeeklyHours: Number(e.target.value) })
                }
              />
            </FormField>
            <FormField id="hotel-min-rest" label="Descanso mínimo entre turnos (h)">
              <Input
                id="hotel-min-rest"
                type="number"
                min={6}
                max={24}
                value={settings.minRestHoursBetweenShifts}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    minRestHoursBetweenShifts: Number(e.target.value),
                  })
                }
              />
            </FormField>
            <FormField id="hotel-max-days" label="Máx. días consecutivos">
              <Input
                id="hotel-max-days"
                type="number"
                min={1}
                max={14}
                value={settings.maxConsecutiveWorkDays}
                onChange={(e) =>
                  setSettings({ ...settings, maxConsecutiveWorkDays: Number(e.target.value) })
                }
              />
            </FormField>
          </div>

          <div className="flex items-center gap-2 border-t border-[#E9ECEF] pt-3">
            <input
              id="allow-area-roster"
              type="checkbox"
              checked={settings.allowEmployeeAreaRosterView}
              onChange={(e) =>
                setSettings({ ...settings, allowEmployeeAreaRosterView: e.target.checked })
              }
              className="h-4 w-4 rounded-[2px] border-[#CED4DA] text-[#1E3A5F] focus:ring-[#1D4ED8]"
            />
            <label htmlFor="allow-area-roster" className="text-[13px] text-[#374151]">
              Permitir que los empleados visualicen el roster completo de su propia área
            </label>
          </div>

          <div className="flex items-center justify-between border-t border-[#E9ECEF] pt-3">
            <span className="font-mono text-[11px] text-[#6B7280]">
              Versión de configuración: v{settings.version}
            </span>
            <Button type="submit" loading={savingSettings}>
              Guardar configuración
            </Button>
          </div>
        </form>
      </Panel>

      <Panel
        title="Áreas y zonas de trabajo"
        description="Sectores utilizados en el roster, checklists y permisos de mostrador."
        actions={
          <Button size="sm" onClick={() => setAreaModalOpen(true)}>
            Nueva área
          </Button>
        }
        bodyClassName="p-0"
      >
        <table className="w-full border-collapse text-left text-[13px]">
          <thead>
            <tr className="border-b border-[#DEE2E6] bg-[#F8F9FA]">
              <th className="px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-[#4B5563]">
                Código
              </th>
              <th className="px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-[#4B5563]">
                Nombre
              </th>
              <th className="px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-[#4B5563]">
                Mostrador
              </th>
              <th className="px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-[#4B5563]">
                Estado
              </th>
              <th className="px-4 py-2 text-right text-[11px] font-semibold uppercase tracking-wide text-[#4B5563]">
                Acción
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E9ECEF]">
            {areas.map((area) => (
              <tr key={area.id} className="h-[38px]">
                <td className="px-4 py-2 font-mono text-[12px] text-[#374151]">{area.code}</td>
                <td className="px-4 py-2 font-medium text-[#111827]">
                  <span className="inline-flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 rounded-[2px] border border-black/10"
                      style={{ backgroundColor: area.colorHex }}
                    />
                    {area.name}
                  </span>
                </td>
                <td className="px-4 py-2">
                  {area.isFrontDesk ? (
                    <StatusBadge tone="info">Recepción / Mostrador</StatusBadge>
                  ) : (
                    <span className="text-[12px] text-[#6B7280]">Operación interna</span>
                  )}
                </td>
                <td className="px-4 py-2">
                  <StatusBadge tone={area.isActive ? 'success' : 'neutral'}>
                    {area.isActive ? 'Activa' : 'Inactiva'}
                  </StatusBadge>
                </td>
                <td className="px-4 py-2 text-right">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      void toggleAreaActive(area);
                    }}
                  >
                    {area.isActive ? 'Desactivar' : 'Activar'}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>

      <Modal
        open={areaModalOpen}
        onClose={() => setAreaModalOpen(false)}
        title="Nueva área de trabajo"
        maxWidthClassName="max-w-md"
      >
        <form
          onSubmit={(e: SyntheticEvent<HTMLFormElement>) => {
            e.preventDefault();
            void createArea();
          }}
          className="space-y-3"
        >
          {areaError && (
            <div
              role="alert"
              className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
            >
              {areaError}
            </div>
          )}
          <FormField id="area-code" label="Código interno" hint="Ej: RECEPTION, LAUNDRY" required>
            <Input
              id="area-code"
              value={areaCode}
              onChange={(e) => setAreaCode(e.target.value.toUpperCase())}
              required
            />
          </FormField>
          <FormField id="area-name" label="Nombre visible" required>
            <Input
              id="area-name"
              value={areaName}
              onChange={(e) => setAreaName(e.target.value)}
              required
            />
          </FormField>
          <FormField id="area-color" label="Color identificador (#RRGGBB)">
            <Input
              id="area-color"
              value={areaColor}
              onChange={(e) => setAreaColor(e.target.value)}
            />
          </FormField>
          <div className="flex items-center gap-2 pt-1">
            <input
              id="area-front-desk"
              type="checkbox"
              checked={areaFrontDesk}
              onChange={(e) => setAreaFrontDesk(e.target.checked)}
              className="h-4 w-4 rounded-[2px] border-[#CED4DA] text-[#1E3A5F]"
            />
            <label htmlFor="area-front-desk" className="text-[13px] text-[#374151]">
              Habilitar permisos operativos de recepción / mostrador
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setAreaModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" loading={savingArea}>
              Crear área
            </Button>
          </div>
        </form>
      </Modal>

      <StepUpModal
        open={stepUpOpen}
        onClose={() => {
          setStepUpOpen(false);
          setPendingRetry(null);
        }}
        onVerified={() => {
          setStepUpOpen(false);
          const retry = pendingRetry;
          setPendingRetry(null);
          retry?.();
        }}
      />
    </div>
  );
}
