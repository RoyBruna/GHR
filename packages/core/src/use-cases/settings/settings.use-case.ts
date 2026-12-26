import {
  mapHotelSettingsToDto,
  mapWorkAreaToDto,
  settingsRepository,
  withAuthContext,
} from '@ghr/db';
import type {
  CreateWorkAreaInput,
  HotelSettingsDto,
  UpdateHotelSettingsInput,
  UpdateWorkAreaInput,
  WorkAreaDto,
} from '@ghr/shared';
import { AppError, assertCan, ERROR_CODES } from '@ghr/shared';
import { recordAudit } from '../../audit';
import {
  getCachedHotelSettings,
  getCachedWorkAreas,
  invalidateHotelSettings,
  invalidateWorkAreas,
  setCachedHotelSettings,
  setCachedWorkAreas,
} from '../../cache/hot-reads-cache';
import {
  assertStepUp,
  type AuthenticatedSession,
  type CoreDeps,
  type RequestMeta,
} from '../../types';

export async function getHotelSettingsUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
): Promise<HotelSettingsDto> {
  assertCan(session.actor, 'settings:read');

  const cached = getCachedHotelSettings(deps.db);
  if (cached) {
    return cached;
  }

  const dto = await withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      if (!settings) {
        throw new AppError(
          ERROR_CODES.NOT_FOUND,
          'La configuración del hotel aún no fue inicializada.',
        );
      }
      return mapHotelSettingsToDto(settings);
    },
    { enforceAppRole: deps.enforceAppRole },
  );
  setCachedHotelSettings(deps.db, dto);
  return dto;
}

export async function updateHotelSettingsUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  input: UpdateHotelSettingsInput,
  meta: RequestMeta,
): Promise<HotelSettingsDto> {
  assertCan(session.actor, 'settings:update');
  assertStepUp(session);

  const dto = await withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const current = await settingsRepository.getHotelSettings(tx);
      if (!current) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Configuración del hotel no encontrada.');
      }

      const updated = await settingsRepository.updateHotelSettings(tx, current.id, input);

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'HOTEL_SETTINGS_UPDATED',
        entityType: 'hotel_settings',
        entityId: updated.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          before: {
            name: current.name,
            maxGuestCapacity: current.maxGuestCapacity,
            totalRooms: current.totalRooms,
            timezone: current.timezone,
            currencyCode: current.currencyCode.trim(),
            allowEmployeeAreaRosterView: current.allowEmployeeAreaRosterView,
          },
          after: {
            name: updated.name,
            maxGuestCapacity: updated.maxGuestCapacity,
            totalRooms: updated.totalRooms,
            timezone: updated.timezone,
            currencyCode: updated.currencyCode.trim(),
            allowEmployeeAreaRosterView: updated.allowEmployeeAreaRosterView,
          },
        },
      });

      return mapHotelSettingsToDto(updated);
    },
    { enforceAppRole: deps.enforceAppRole },
  );
  invalidateHotelSettings(deps.db);
  return dto;
}

export async function listWorkAreasUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  includeInactive = false,
): Promise<WorkAreaDto[]> {
  assertCan(session.actor, 'areas:read');
  const effectiveIncludeInactive = session.actor.role === 'OWNER' ? includeInactive : false;

  const cached = getCachedWorkAreas(deps.db, effectiveIncludeInactive);
  if (cached) {
    return cached;
  }

  const areas = await withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const rows = await settingsRepository.listWorkAreas(tx, effectiveIncludeInactive);
      return rows.map(mapWorkAreaToDto);
    },
    { enforceAppRole: deps.enforceAppRole },
  );
  setCachedWorkAreas(deps.db, effectiveIncludeInactive, areas);
  return areas;
}

export async function createWorkAreaUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  input: CreateWorkAreaInput,
  meta: RequestMeta,
): Promise<WorkAreaDto> {
  assertCan(session.actor, 'areas:manage');

  const createdDto = await withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const existing = await settingsRepository.findWorkAreaByCode(tx, input.code);
      if (existing) {
        throw new AppError(ERROR_CODES.CONFLICT, `Ya existe un área con el código ${input.code}.`);
      }

      const created = await settingsRepository.createWorkArea(tx, input);

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'WORK_AREA_CREATED',
        entityType: 'work_area',
        entityId: created.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { code: created.code, name: created.name, isFrontDesk: created.isFrontDesk },
      });

      return mapWorkAreaToDto(created);
    },
    { enforceAppRole: deps.enforceAppRole },
  );
  invalidateWorkAreas(deps.db);
  return createdDto;
}

export async function updateWorkAreaUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  areaId: string,
  input: UpdateWorkAreaInput,
  meta: RequestMeta,
): Promise<WorkAreaDto> {
  assertCan(session.actor, 'areas:manage');

  const updatedDto = await withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const before = await settingsRepository.findWorkAreaById(tx, areaId);
      if (!before) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Área de trabajo no encontrada.');
      }

      const updated = await settingsRepository.updateWorkArea(tx, areaId, input);
      if (!updated) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Área de trabajo no encontrada.');
      }

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'WORK_AREA_UPDATED',
        entityType: 'work_area',
        entityId: areaId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          before: {
            name: before.name,
            isFrontDesk: before.isFrontDesk,
            isActive: before.isActive,
          },
          after: {
            name: updated.name,
            isFrontDesk: updated.isFrontDesk,
            isActive: updated.isActive,
          },
        },
      });

      return mapWorkAreaToDto(updated);
    },
    { enforceAppRole: deps.enforceAppRole },
  );
  invalidateWorkAreas(deps.db);
  return updatedDto;
}
