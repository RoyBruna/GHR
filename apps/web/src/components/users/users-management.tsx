'use client';

import type { PaginatedResult, UserDto, UserRole, UserStatus, WorkAreaDto } from '@ghr/shared';
import {
  Button,
  ConfirmDialog,
  DataTable,
  type DataTableColumn,
  FormField,
  Input,
  Modal,
  Select,
  StatusBadge,
} from '@ghr/ui';
import { type SyntheticEvent, useCallback, useEffect, useState } from 'react';
import { StepUpModal } from '@/components/auth/step-up-modal';
import { apiRequest, ClientApiError } from '@/lib/http/client-api';

interface UsersManagementProps {
  currentUserId: string;
  initialAreas: WorkAreaDto[];
}

const ROLE_LABELS: Record<UserRole, string> = {
  OWNER: 'Owner',
  MANAGER: 'Manager',
  EMPLOYEE: 'Empleado',
};

const STATUS_BADGE: Record<UserStatus, { label: string; tone: 'success' | 'warning' | 'danger' }> =
  {
    ACTIVE: { label: 'Activo', tone: 'success' },
    INVITED: { label: 'Invitado', tone: 'warning' },
    DISABLED: { label: 'Desactivado', tone: 'danger' },
  };

export function UsersManagement({ currentUserId, initialAreas }: UsersManagementProps) {
  const [data, setData] = useState<PaginatedResult<UserDto> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [areaFilter, setAreaFilter] = useState('');

  const [bannerLink, setBannerLink] = useState<{
    title: string;
    url: string;
    expiresAt: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [invitePhone, setInvitePhone] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('EMPLOYEE');
  const [inviteAreaId, setInviteAreaId] = useState('');
  const [inviteSubmitting, setInviteSubmitting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  const [roleTarget, setRoleTarget] = useState<UserDto | null>(null);
  const [nextRole, setNextRole] = useState<UserRole>('EMPLOYEE');
  const [roleSubmitting, setRoleSubmitting] = useState(false);
  const [roleError, setRoleError] = useState<string | null>(null);

  const [statusTarget, setStatusTarget] = useState<UserDto | null>(null);
  const [statusSubmitting, setStatusSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [stepUpOpen, setStepUpOpen] = useState(false);
  const [pendingRetry, setPendingRetry] = useState<(() => void) | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '20' });
      if (search.trim()) params.set('search', search.trim());
      if (roleFilter) params.set('role', roleFilter);
      if (statusFilter) params.set('status', statusFilter);
      if (areaFilter) params.set('areaId', areaFilter);

      const res = await apiRequest<PaginatedResult<UserDto>>(`/api/v1/users?${params.toString()}`);
      setData(res);
    } catch (err: unknown) {
      setError(err instanceof ClientApiError ? err.message : 'Error al cargar los usuarios.');
    } finally {
      setLoading(false);
    }
  }, [page, search, roleFilter, statusFilter, areaFilter]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  function handleStepUpNeeded(retryFn: () => void) {
    setPendingRetry(() => retryFn);
    setStepUpOpen(true);
  }

  async function submitInvite() {
    setInviteError(null);
    setInviteSubmitting(true);
    try {
      const res = await apiRequest<{
        user: UserDto;
        invitationUrl: string;
        expiresAt: string;
      }>('/api/v1/users', {
        method: 'POST',
        body: {
          email: inviteEmail,
          fullName: inviteName,
          phone: invitePhone.trim() || null,
          role: inviteRole,
          primaryAreaId: inviteAreaId || null,
          areaAssignments:
            inviteRole === 'MANAGER' && inviteAreaId
              ? [{ areaId: inviteAreaId, isAreaManager: true }]
              : undefined,
        },
      });
      setInviteOpen(false);
      setInviteEmail('');
      setInviteName('');
      setInvitePhone('');
      setInviteRole('EMPLOYEE');
      setInviteAreaId('');
      setBannerLink({
        title: `Invitación creada para ${res.user.fullName}`,
        url: res.invitationUrl,
        expiresAt: res.expiresAt,
      });
      setCopied(false);
      await loadUsers();
    } catch (err: unknown) {
      if (err instanceof ClientApiError && err.code === 'STEP_UP_REQUIRED') {
        handleStepUpNeeded(() => {
          void submitInvite();
        });
        return;
      }
      setInviteError(
        err instanceof ClientApiError ? err.message : 'No se pudo invitar al usuario.',
      );
    } finally {
      setInviteSubmitting(false);
    }
  }

  async function submitRoleChange() {
    if (!roleTarget) return;
    setRoleError(null);
    setRoleSubmitting(true);
    try {
      await apiRequest(`/api/v1/users/${roleTarget.id}/role`, {
        method: 'PATCH',
        body: { role: nextRole, expectedVersion: roleTarget.version },
      });
      setRoleTarget(null);
      await loadUsers();
    } catch (err: unknown) {
      if (err instanceof ClientApiError && err.code === 'STEP_UP_REQUIRED') {
        handleStepUpNeeded(() => {
          void submitRoleChange();
        });
        return;
      }
      setRoleError(err instanceof ClientApiError ? err.message : 'No se pudo actualizar el rol.');
    } finally {
      setRoleSubmitting(false);
    }
  }

  async function submitStatusToggle() {
    if (!statusTarget) return;
    setActionError(null);
    setStatusSubmitting(true);
    const targetStatus: 'ACTIVE' | 'DISABLED' =
      statusTarget.status === 'DISABLED' ? 'ACTIVE' : 'DISABLED';

    try {
      await apiRequest(`/api/v1/users/${statusTarget.id}/status`, {
        method: 'PATCH',
        body: { status: targetStatus, expectedVersion: statusTarget.version },
      });
      setStatusTarget(null);
      await loadUsers();
    } catch (err: unknown) {
      if (err instanceof ClientApiError && err.code === 'STEP_UP_REQUIRED') {
        handleStepUpNeeded(() => {
          void submitStatusToggle();
        });
        return;
      }
      setActionError(err instanceof ClientApiError ? err.message : 'No se pudo cambiar el estado.');
      setStatusTarget(null);
    } finally {
      setStatusSubmitting(false);
    }
  }

  async function requestResetLink(user: UserDto) {
    setActionError(null);
    try {
      const res = await apiRequest<{ resetUrl: string; expiresAt: string }>(
        `/api/v1/users/${user.id}/reset-password-link`,
        { method: 'POST' },
      );
      setBannerLink({
        title: `Enlace de un solo uso para ${user.fullName}`,
        url: res.resetUrl,
        expiresAt: res.expiresAt,
      });
      setCopied(false);
    } catch (err: unknown) {
      if (err instanceof ClientApiError && err.code === 'STEP_UP_REQUIRED') {
        handleStepUpNeeded(() => {
          void requestResetLink(user);
        });
        return;
      }
      setActionError(err instanceof ClientApiError ? err.message : 'No se pudo generar el enlace.');
    }
  }

  const columns: DataTableColumn<UserDto>[] = [
    {
      key: 'fullName',
      header: 'Personal',
      render: (user) => (
        <div>
          <p className="font-medium text-[#111827]">{user.fullName}</p>
          <p className="font-mono text-[11px] text-[#6B7280]">{user.email}</p>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Rol',
      render: (user) => (
        <StatusBadge tone={user.role === 'OWNER' ? 'info' : 'neutral'}>
          {ROLE_LABELS[user.role]}
        </StatusBadge>
      ),
    },
    {
      key: 'area',
      header: 'Área principal',
      render: (user) => (
        <span className="text-[#374151]">{user.primaryAreaName ?? 'Sin asignar'}</span>
      ),
    },
    {
      key: 'status',
      header: 'Estado',
      render: (user) => {
        const badge = STATUS_BADGE[user.status];
        return (
          <div className="flex items-center gap-1.5">
            <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
            {user.isLocked && <StatusBadge tone="danger">Bloqueado</StatusBadge>}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Acciones',
      align: 'right',
      render: (user) => (
        <div className="flex items-center justify-end gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setRoleTarget(user);
              setNextRole(user.role);
              setRoleError(null);
            }}
          >
            Rol
          </Button>
          {user.status !== 'DISABLED' && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void requestResetLink(user);
              }}
            >
              {user.status === 'INVITED' ? 'Reenviar enlace' : 'Reset'}
            </Button>
          )}
          {user.id !== currentUserId && user.status !== 'INVITED' && (
            <Button
              variant={user.status === 'DISABLED' ? 'secondary' : 'danger'}
              size="sm"
              onClick={() => setStatusTarget(user)}
            >
              {user.status === 'DISABLED' ? 'Reactivar' : 'Desactivar'}
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-[#111827]">
            Usuarios y roles
          </h1>
          <p className="text-[13px] text-[#4B5563]">
            Alta cerrada por invitación de un solo uso y control de acceso por rol.
          </p>
        </div>
        <Button onClick={() => setInviteOpen(true)}>Invitar empleado</Button>
      </div>

      {actionError && (
        <div
          role="alert"
          className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
        >
          {actionError}
        </div>
      )}

      {bannerLink && (
        <div
          role="status"
          className="rounded-[4px] border border-[#BFDBFE] bg-[#EFF6FF] p-3 text-[12px] text-[#1E3A5F]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">{bannerLink.title}</p>
            <Button variant="ghost" size="sm" onClick={() => setBannerLink(null)}>
              Ocultar
            </Button>
          </div>
          <p className="mt-1 text-[#374151]">
            Compartí este enlace de un solo uso de forma segura. No volverá a mostrarse al recargar.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="flex-1 truncate rounded-[2px] border border-[#BFDBFE] bg-white px-2 py-1 font-mono text-[11px] text-[#111827]">
              {bannerLink.url}
            </code>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void navigator.clipboard.writeText(bannerLink.url).then(() => setCopied(true));
              }}
            >
              {copied ? 'Copiado' : 'Copiar enlace'}
            </Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 rounded-[4px] border border-[#DEE2E6] bg-white p-3 sm:grid-cols-2 lg:grid-cols-4">
        <Input
          aria-label="Buscar por nombre o correo"
          placeholder="Buscar por nombre o correo..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <Select
          aria-label="Filtrar por rol"
          value={roleFilter}
          onChange={(e) => {
            setRoleFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Todos los roles</option>
          <option value="OWNER">Owner</option>
          <option value="MANAGER">Manager</option>
          <option value="EMPLOYEE">Empleado</option>
        </Select>
        <Select
          aria-label="Filtrar por estado"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Todos los estados</option>
          <option value="ACTIVE">Activos</option>
          <option value="INVITED">Invitados</option>
          <option value="DISABLED">Desactivados</option>
        </Select>
        <Select
          aria-label="Filtrar por área"
          value={areaFilter}
          onChange={(e) => {
            setAreaFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Todas las áreas</option>
          {initialAreas.map((area) => (
            <option key={area.id} value={area.id}>
              {area.name}
            </option>
          ))}
        </Select>
      </div>

      <DataTable
        columns={columns}
        rows={data?.items ?? []}
        rowKey={(u) => u.id}
        loading={loading}
        error={error}
        onRetry={() => {
          void loadUsers();
        }}
        emptyTitle="Sin usuarios encontrados"
        emptyDescription="Probá ajustar los filtros o invitá un nuevo miembro del personal."
        pagination={
          data
            ? {
                page: data.pagination.page,
                totalPages: data.pagination.totalPages,
                totalItems: data.pagination.totalItems,
                onPageChange: setPage,
              }
            : undefined
        }
      />

      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invitar nuevo empleado"
        description="Se generará un enlace de activación de un solo uso válido por 48 horas."
      >
        <form
          onSubmit={(e: SyntheticEvent<HTMLFormElement>) => {
            e.preventDefault();
            void submitInvite();
          }}
          className="space-y-3"
        >
          {inviteError && (
            <div
              role="alert"
              className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
            >
              {inviteError}
            </div>
          )}
          <FormField id="inv-name" label="Nombre completo" required>
            <Input
              id="inv-name"
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
              required
            />
          </FormField>
          <FormField id="inv-email" label="Correo electrónico" required>
            <Input
              id="inv-email"
              type="email"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              required
            />
          </FormField>
          <FormField id="inv-phone" label="Teléfono">
            <Input
              id="inv-phone"
              value={invitePhone}
              onChange={(e) => setInvitePhone(e.target.value)}
            />
          </FormField>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField id="inv-role" label="Rol" required>
              <Select
                id="inv-role"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as UserRole)}
              >
                <option value="EMPLOYEE">Empleado</option>
                <option value="MANAGER">Manager (Jefe de turno)</option>
                <option value="OWNER">Owner / Admin</option>
              </Select>
            </FormField>
            <FormField id="inv-area" label="Área principal">
              <Select
                id="inv-area"
                value={inviteAreaId}
                onChange={(e) => setInviteAreaId(e.target.value)}
              >
                <option value="">Sin asignar</option>
                {initialAreas.map((area) => (
                  <option key={area.id} value={area.id}>
                    {area.name}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setInviteOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" loading={inviteSubmitting}>
              Crear invitación
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(roleTarget)}
        onClose={() => setRoleTarget(null)}
        title="Cambiar rol de usuario"
        description={
          roleTarget
            ? `Se cerrarán las sesiones activas de ${roleTarget.fullName} para aplicar el nuevo rol.`
            : undefined
        }
        maxWidthClassName="max-w-md"
      >
        <div className="space-y-4">
          {roleError && (
            <div
              role="alert"
              className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
            >
              {roleError}
            </div>
          )}
          <FormField id="change-role-select" label="Nuevo rol">
            <Select
              id="change-role-select"
              value={nextRole}
              onChange={(e) => setNextRole(e.target.value as UserRole)}
            >
              <option value="EMPLOYEE">Empleado</option>
              <option value="MANAGER">Manager (Jefe de turno)</option>
              <option value="OWNER">Owner / Admin</option>
            </Select>
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRoleTarget(null)}>
              Cancelar
            </Button>
            <Button
              loading={roleSubmitting}
              onClick={() => {
                void submitRoleChange();
              }}
            >
              Guardar rol
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(statusTarget)}
        title={
          statusTarget?.status === 'DISABLED' ? 'Reactivar cuenta' : 'Desactivar cuenta de usuario'
        }
        description={
          statusTarget?.status === 'DISABLED'
            ? `¿Confirmás reactivar el acceso de ${statusTarget.fullName}? Se limpiará cualquier bloqueo por intentos fallidos.`
            : `¿Confirmás desactivar la cuenta de ${statusTarget?.fullName ?? ''}? Sus sesiones activas serán revocadas de inmediato.`
        }
        confirmLabel={statusTarget?.status === 'DISABLED' ? 'Reactivar' : 'Desactivar'}
        destructive={statusTarget?.status !== 'DISABLED'}
        loading={statusSubmitting}
        onCancel={() => setStatusTarget(null)}
        onConfirm={() => {
          void submitStatusToggle();
        }}
      />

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
