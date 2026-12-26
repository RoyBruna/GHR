'use client';

import type {
  HousekeepingBoardDto,
  HousekeepingPriority,
  HousekeepingStatus,
  HousekeepingTaskDto,
  HousekeepingTaskStatus,
  RoomDto,
} from '@ghr/shared';
import {
  Button,
  DataTable,
  type DataTableColumn,
  FormField,
  Input,
  KpiStrip,
  Modal,
  Panel,
  Select,
  StatusBadge,
} from '@ghr/ui';
import { type SyntheticEvent, useCallback, useEffect, useState } from 'react';
import { apiRequest } from '@/lib/http/client-api';

interface HousekeepingWorkspaceProps {
  canManage: boolean;
}

const HK_LABELS: Record<HousekeepingStatus, string> = {
  DIRTY: 'Sucia',
  CLEANING: 'En limpieza',
  CLEAN: 'Limpia',
  INSPECTED: 'Inspeccionada',
  OUT_OF_ORDER: 'Fuera de servicio',
};

const HK_TONES: Record<HousekeepingStatus, 'danger' | 'warning' | 'info' | 'success' | 'neutral'> =
  {
    DIRTY: 'danger',
    CLEANING: 'warning',
    CLEAN: 'info',
    INSPECTED: 'success',
    OUT_OF_ORDER: 'neutral',
  };

const TASK_STATUS_LABELS: Record<HousekeepingTaskStatus, string> = {
  PENDING: 'Pendiente',
  IN_PROGRESS: 'En curso',
  COMPLETED: 'Completada',
  INSPECTED: 'Inspeccionada',
};

const PRIORITY_LABELS: Record<HousekeepingPriority, string> = {
  LOW: 'Baja',
  NORMAL: 'Normal',
  HIGH: 'Alta',
  URGENT: 'Urgente',
};

export function HousekeepingWorkspace({ canManage }: HousekeepingWorkspaceProps) {
  const [board, setBoard] = useState<HousekeepingBoardDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [newRoomId, setNewRoomId] = useState('');
  const [newPriority, setNewPriority] = useState<HousekeepingPriority>('NORMAL');
  const [newAssignee, setNewAssignee] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [creatingTask, setCreatingTask] = useState(false);

  const loadBoard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (dateFilter) {
        params.set('date', dateFilter);
      }
      if (statusFilter) {
        params.set('status', statusFilter);
      }
      const query = params.toString() ? `?${params.toString()}` : '';
      const res = await apiRequest<HousekeepingBoardDto>(`/api/v1/housekeeping${query}`);
      setBoard(res);
      if (!dateFilter) {
        setDateFilter(res.date);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo cargar el tablero de housekeeping.',
      );
    } finally {
      setLoading(false);
    }
  }, [dateFilter, statusFilter]);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard]);

  async function handleQuickRoomStatus(room: RoomDto, nextStatus: HousekeepingStatus) {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/v1/rooms/${room.id}/housekeeping`, {
        method: 'PATCH',
        body: { housekeepingStatus: nextStatus, expectedVersion: room.version },
      });
      setNotice(`Habitación ${room.roomNumber} actualizada a ${HK_LABELS[nextStatus]}.`);
      await loadBoard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la habitación.');
    }
  }

  async function handleTaskTransition(
    task: HousekeepingTaskDto,
    nextStatus: HousekeepingTaskStatus,
  ) {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/v1/housekeeping/tasks/${task.id}`, {
        method: 'PATCH',
        body: { status: nextStatus, expectedVersion: task.version },
      });
      setNotice(
        `Tarea de Hab. ${task.roomNumber} actualizada a ${TASK_STATUS_LABELS[nextStatus]}.`,
      );
      await loadBoard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la tarea.');
    }
  }

  async function handleCreateTask(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!newRoomId || !board) {
      return;
    }
    setCreatingTask(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/v1/housekeeping/tasks', {
        method: 'POST',
        body: {
          roomId: newRoomId,
          taskDate: dateFilter || board.date,
          priority: newPriority,
          assignedTo: newAssignee || null,
          notes: newNotes.trim() || null,
        },
      });
      setTaskModalOpen(false);
      setNewRoomId('');
      setNewNotes('');
      setNewAssignee('');
      setNewPriority('NORMAL');
      setNotice('Tarea de limpieza creada.');
      await loadBoard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear la tarea.');
    } finally {
      setCreatingTask(false);
    }
  }

  const taskColumns: DataTableColumn<HousekeepingTaskDto>[] = [
    {
      key: 'room',
      header: 'Hab.',
      render: (row) => (
        <div>
          <span className="font-mono font-semibold text-[#111827]">{row.roomNumber}</span>
          <p className="text-[11px] text-[#6B7280]">{row.floorOrWing}</p>
        </div>
      ),
    },
    {
      key: 'priority',
      header: 'Prioridad',
      render: (row) => (
        <StatusBadge
          tone={
            row.priority === 'URGENT' ? 'danger' : row.priority === 'HIGH' ? 'warning' : 'neutral'
          }
        >
          {PRIORITY_LABELS[row.priority]}
        </StatusBadge>
      ),
    },
    {
      key: 'assignee',
      header: 'Asignada a',
      render: (row) => row.assignedToName ?? 'Sin asignar',
    },
    {
      key: 'status',
      header: 'Estado',
      render: (row) => (
        <StatusBadge tone={HK_TONES[row.roomHousekeepingStatus]}>
          {TASK_STATUS_LABELS[row.status]}
        </StatusBadge>
      ),
    },
    {
      key: 'notes',
      header: 'Notas',
      render: (row) => <span className="text-[12px] text-[#4B5563]">{row.notes ?? '—'}</span>,
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (row) => (
        <div className="flex justify-end gap-1.5">
          {row.status === 'PENDING' && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleTaskTransition(row, 'IN_PROGRESS')}
            >
              Iniciar
            </Button>
          )}
          {(row.status === 'PENDING' || row.status === 'IN_PROGRESS') && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleTaskTransition(row, 'COMPLETED')}
            >
              Completar
            </Button>
          )}
          {canManage && row.status === 'COMPLETED' && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => void handleTaskTransition(row, 'INSPECTED')}
            >
              Inspeccionar
            </Button>
          )}
        </div>
      ),
    },
  ];

  const roomColumns: DataTableColumn<RoomDto>[] = [
    {
      key: 'room',
      header: 'Habitación',
      render: (row) => (
        <span className="font-mono font-semibold text-[#111827]">{row.roomNumber}</span>
      ),
    },
    { key: 'floor', header: 'Piso / Ala', render: (row) => row.floorOrWing },
    {
      key: 'hk',
      header: 'Limpieza',
      render: (row) => (
        <StatusBadge tone={HK_TONES[row.housekeepingStatus]}>
          {HK_LABELS[row.housekeepingStatus]}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (row) => (
        <div className="flex justify-end gap-1.5">
          {row.housekeepingStatus !== 'CLEAN' && row.housekeepingStatus !== 'OUT_OF_ORDER' && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleQuickRoomStatus(row, 'CLEAN')}
            >
              Marcar limpia
            </Button>
          )}
          {canManage && row.housekeepingStatus === 'CLEAN' && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => void handleQuickRoomStatus(row, 'INSPECTED')}
            >
              Aprobar
            </Button>
          )}
          {canManage && row.housekeepingStatus !== 'OUT_OF_ORDER' && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void handleQuickRoomStatus(row, 'OUT_OF_ORDER')}
            >
              Fuera serv.
            </Button>
          )}
          {canManage && row.housekeepingStatus === 'OUT_OF_ORDER' && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleQuickRoomStatus(row, 'DIRTY')}
            >
              Reactivar
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-[#111827]">
            Housekeeping por habitación
          </h1>
          <p className="text-[13px] text-[#4B5563]">
            Estado de limpieza independiente de la ocupación, asignación diaria y bloqueo automático
            de check-in en habitaciones sucias.
          </p>
        </div>
        {canManage && <Button onClick={() => setTaskModalOpen(true)}>+ Asignar tarea</Button>}
      </div>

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

      {board && (
        <KpiStrip
          items={[
            { label: 'Sucias', value: board.counts.DIRTY, sublabel: 'Requieren limpieza' },
            { label: 'En limpieza', value: board.counts.CLEANING, sublabel: 'En progreso' },
            { label: 'Limpias', value: board.counts.CLEAN, sublabel: 'Listas / a revisar' },
            { label: 'Inspeccionadas', value: board.counts.INSPECTED, sublabel: 'Aprobadas' },
            {
              label: 'Fuera de servicio',
              value: board.counts.OUT_OF_ORDER,
              sublabel: 'Bloqueadas para check-in',
            },
          ]}
        />
      )}

      <Panel
        title="Tareas del día"
        description="Se crean automáticamente al completar un check-out en recepción."
        actions={
          <Input
            type="date"
            aria-label="Fecha de tareas de housekeeping"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="h-8 w-auto text-[12px]"
          />
        }
        bodyClassName="p-0"
      >
        <DataTable
          columns={taskColumns}
          rows={board?.tasks ?? []}
          rowKey={(row) => row.id}
          loading={loading}
          emptyTitle="Sin tareas para esta fecha"
          emptyDescription="Las habitaciones que hagan check-out hoy generarán tareas automáticamente."
        />
      </Panel>

      <Panel
        title="Estado de limpieza por habitación"
        actions={
          <Select
            aria-label="Filtrar habitaciones por estado de limpieza"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-8 w-auto text-[12px]"
          >
            <option value="">Todos los estados</option>
            {(Object.keys(HK_LABELS) as HousekeepingStatus[]).map((st) => (
              <option key={st} value={st}>
                {HK_LABELS[st]}
              </option>
            ))}
          </Select>
        }
        bodyClassName="p-0"
      >
        <DataTable
          columns={roomColumns}
          rows={board?.rooms ?? []}
          rowKey={(row) => row.id}
          loading={loading}
          emptyTitle="Sin habitaciones"
          emptyDescription="No hay habitaciones que coincidan con el filtro seleccionado."
        />
      </Panel>

      <Modal
        open={taskModalOpen}
        onClose={() => setTaskModalOpen(false)}
        title="Nueva tarea de housekeeping"
        maxWidthClassName="max-w-md"
      >
        <form
          onSubmit={(e) => {
            void handleCreateTask(e);
          }}
          className="space-y-3"
        >
          <FormField id="hk-room" label="Habitación" required>
            <Select
              id="hk-room"
              value={newRoomId}
              onChange={(e) => setNewRoomId(e.target.value)}
              required
            >
              <option value="">Seleccionar habitación...</option>
              {(board?.rooms ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  Hab. {r.roomNumber} — {r.floorOrWing} ({HK_LABELS[r.housekeepingStatus]})
                </option>
              ))}
            </Select>
          </FormField>
          <FormField id="hk-priority" label="Prioridad" required>
            <Select
              id="hk-priority"
              value={newPriority}
              onChange={(e) => setNewPriority(e.target.value as HousekeepingPriority)}
            >
              <option value="LOW">Baja</option>
              <option value="NORMAL">Normal</option>
              <option value="HIGH">Alta</option>
              <option value="URGENT">Urgente</option>
            </Select>
          </FormField>
          <FormField id="hk-assignee" label="Asignar a (opcional)">
            <Select
              id="hk-assignee"
              value={newAssignee}
              onChange={(e) => setNewAssignee(e.target.value)}
            >
              <option value="">Sin asignar</option>
              {(board?.staffOptions ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField id="hk-notes" label="Indicaciones (opcional)">
            <Input
              id="hk-notes"
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              placeholder="Ej: Cambio completo de blanquería"
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setTaskModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" loading={creatingTask}>
              Crear tarea
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
