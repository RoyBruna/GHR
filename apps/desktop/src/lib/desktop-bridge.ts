import type { AuthUserDto, ReceptionTodayDto, RoomStatus } from '@ghr/shared';
import { invoke } from '@tauri-apps/api/core';
import type { TerminalConfig } from './desktop-logic';
import { validateTerminalConfigInput } from './desktop-logic';

export type DesktopErrorCode =
  'OFFLINE' | 'UNAUTHORIZED' | 'FORBIDDEN' | 'CONFLICT' | 'VALIDATION_ERROR' | 'INTERNAL_ERROR';

export class DesktopBridgeError extends Error {
  public readonly code: DesktopErrorCode;

  constructor(code: DesktopErrorCode, message: string) {
    super(message);
    this.name = 'DesktopBridgeError';
    this.code = code;
  }
}

export interface DesktopSessionState {
  user: AuthUserDto;
  deviceName: string;
}

export interface DesktopBridge {
  isTauri: boolean;
  getTerminalConfig(): Promise<TerminalConfig>;
  saveTerminalConfig(cfg: TerminalConfig): Promise<TerminalConfig>;
  restoreSession(): Promise<DesktopSessionState | null>;
  login(input: { email: string; password: string }): Promise<DesktopSessionState>;
  verifyUnlockPassword(password: string): Promise<boolean>;
  logout(): Promise<void>;
  fetchReceptionToday(): Promise<ReceptionTodayDto>;
  checkInReservation(id: string, expectedVersion: number): Promise<void>;
  checkOutReservation(id: string, expectedVersion: number): Promise<void>;
  updateRoomStatus(id: string, status: RoomStatus, expectedVersion: number): Promise<void>;
}

interface RustErrorPayload {
  code?: string;
  message?: string;
}

function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ !==
      'undefined'
  );
}

function toDesktopError(err: unknown): DesktopBridgeError {
  if (err instanceof DesktopBridgeError) {
    return err;
  }

  if (typeof err === 'string') {
    try {
      const parsed = JSON.parse(err) as RustErrorPayload;
      return new DesktopBridgeError(
        mapErrorCode(parsed.code),
        parsed.message ?? 'Error al comunicarse con la aplicación.',
      );
    } catch {
      return new DesktopBridgeError('INTERNAL_ERROR', err);
    }
  }

  if (err && typeof err === 'object') {
    const rec = err as RustErrorPayload;
    if (typeof rec.message === 'string') {
      return new DesktopBridgeError(mapErrorCode(rec.code), rec.message);
    }
  }

  return new DesktopBridgeError(
    'INTERNAL_ERROR',
    'Ocurrió un error inesperado. Reintentá en unos segundos.',
  );
}

function mapErrorCode(raw: string | undefined): DesktopErrorCode {
  switch (raw) {
    case 'OFFLINE':
    case 'NETWORK_ERROR':
    case 'TIMEOUT':
      return 'OFFLINE';
    case 'UNAUTHORIZED':
    case 'INVALID_CREDENTIALS':
      return 'UNAUTHORIZED';
    case 'FORBIDDEN':
      return 'FORBIDDEN';
    case 'CONFLICT':
    case 'VERSION_CONFLICT':
    case 'ROOM_UNAVAILABLE':
      return 'CONFLICT';
    case 'VALIDATION_ERROR':
    case 'BUSINESS_RULE_VIOLATION':
      return 'VALIDATION_ERROR';
    default:
      return 'INTERNAL_ERROR';
  }
}

function createTauriBridge(): DesktopBridge {
  return {
    isTauri: true,
    async getTerminalConfig() {
      try {
        return await invoke<TerminalConfig>('get_terminal_config');
      } catch (err) {
        throw toDesktopError(err);
      }
    },
    async saveTerminalConfig(cfg) {
      try {
        return await invoke<TerminalConfig>('save_terminal_config', { config: cfg });
      } catch (err) {
        throw toDesktopError(err);
      }
    },
    async restoreSession() {
      try {
        return await invoke<DesktopSessionState | null>('restore_session');
      } catch (err) {
        const parsed = toDesktopError(err);
        if (parsed.code === 'UNAUTHORIZED') {
          return null;
        }
        throw parsed;
      }
    },
    async login(input) {
      try {
        return await invoke<DesktopSessionState>('login', {
          email: input.email,
          password: input.password,
        });
      } catch (err) {
        throw toDesktopError(err);
      }
    },
    async verifyUnlockPassword(password) {
      try {
        return await invoke<boolean>('verify_unlock_password', { password });
      } catch (err) {
        throw toDesktopError(err);
      }
    },
    async logout() {
      try {
        await invoke('logout');
      } catch (err) {
        throw toDesktopError(err);
      }
    },
    async fetchReceptionToday() {
      try {
        return await invoke<ReceptionTodayDto>('fetch_reception_today');
      } catch (err) {
        throw toDesktopError(err);
      }
    },
    async checkInReservation(id, expectedVersion) {
      try {
        await invoke('check_in_reservation', { id, expectedVersion });
      } catch (err) {
        throw toDesktopError(err);
      }
    },
    async checkOutReservation(id, expectedVersion) {
      try {
        await invoke('check_out_reservation', { id, expectedVersion });
      } catch (err) {
        throw toDesktopError(err);
      }
    },
    async updateRoomStatus(id, status, expectedVersion) {
      try {
        await invoke('update_room_status', { id, status, expectedVersion });
      } catch (err) {
        throw toDesktopError(err);
      }
    },
  };
}

// In-memory preview bridge used strictly when running `vite --port 1420` outside Tauri.
// Tokens are never persisted to localStorage or disk.
function createBrowserPreviewBridge(): DesktopBridge {
  let config: TerminalConfig = {
    apiBaseUrl: 'http://localhost:3000',
    deviceName: 'Recepción Preview',
    autoLockMinutes: 15,
  };
  let accessToken: string | null = null;
  let refreshToken: string | null = null;
  let activeUser: AuthUserDto | null = null;

  async function apiFetch<T>(
    path: string,
    init: { method?: string; body?: unknown; auth?: boolean; idempotencyKey?: string } = {},
  ): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (init.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (init.auth !== false && accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }
    if (init.idempotencyKey) {
      headers['Idempotency-Key'] = init.idempotencyKey;
    }

    let response: Response;
    try {
      response = await fetch(`${config.apiBaseUrl}${path}`, {
        method: init.method ?? 'GET',
        headers,
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      });
    } catch {
      throw new DesktopBridgeError(
        'OFFLINE',
        'Sin conexión con el servidor GHR. Reintentando automáticamente.',
      );
    }

    if (response.status === 401 && init.auth !== false && refreshToken) {
      const refreshed = await fetch(`${config.apiBaseUrl}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ refreshToken }),
      }).catch(() => null);

      if (refreshed?.ok) {
        const rotated = (await refreshed.json()) as { accessToken: string; refreshToken: string };
        accessToken = rotated.accessToken;
        refreshToken = rotated.refreshToken;
        return apiFetch<T>(path, init);
      }
      accessToken = null;
      refreshToken = null;
      activeUser = null;
    }

    const payload = (await response.json().catch(() => null)) as
      ({ error?: { code?: string; message?: string } } & T) | null;

    if (!response.ok) {
      throw new DesktopBridgeError(
        mapErrorCode(payload?.error?.code),
        payload?.error?.message ?? `Error HTTP ${response.status}`,
      );
    }

    return payload as T;
  }

  return {
    isTauri: false,
    getTerminalConfig() {
      return Promise.resolve({ ...config });
    },
    saveTerminalConfig(next) {
      const checked = validateTerminalConfigInput(next, import.meta.env.DEV);
      if (!checked.valid || !checked.normalized) {
        return Promise.reject(
          new DesktopBridgeError('VALIDATION_ERROR', checked.error ?? 'Configuración inválida.'),
        );
      }
      config = checked.normalized;
      return Promise.resolve({ ...config });
    },
    restoreSession() {
      return Promise.resolve(
        activeUser ? { user: activeUser, deviceName: config.deviceName } : null,
      );
    },
    async login(input) {
      const data = await apiFetch<{
        user: AuthUserDto;
        accessToken: string;
        refreshToken: string;
      }>('/api/v1/auth/login', {
        method: 'POST',
        auth: false,
        body: {
          email: input.email,
          password: input.password,
          clientType: 'DESKTOP',
          deviceName: config.deviceName,
        },
      });
      accessToken = data.accessToken;
      refreshToken = data.refreshToken;
      activeUser = data.user;
      return { user: data.user, deviceName: config.deviceName };
    },
    async verifyUnlockPassword(password) {
      if (!activeUser) return false;
      try {
        await apiFetch('/api/v1/auth/elevate', {
          method: 'POST',
          body: { password },
        });
        return true;
      } catch {
        return false;
      }
    },
    async logout() {
      if (accessToken) {
        await apiFetch('/api/v1/auth/logout', { method: 'POST' }).catch(() => undefined);
      }
      accessToken = null;
      refreshToken = null;
      activeUser = null;
    },
    async fetchReceptionToday() {
      const res = await apiFetch<{ today: ReceptionTodayDto }>('/api/v1/desktop/today');
      return res.today;
    },
    async checkInReservation(id, expectedVersion) {
      await apiFetch(`/api/v1/reservations/${id}/check-in`, {
        method: 'POST',
        idempotencyKey: globalThis.crypto.randomUUID(),
        body: { expectedVersion },
      });
    },
    async checkOutReservation(id, expectedVersion) {
      await apiFetch(`/api/v1/reservations/${id}/check-out`, {
        method: 'POST',
        idempotencyKey: globalThis.crypto.randomUUID(),
        body: { expectedVersion },
      });
    },
    async updateRoomStatus(id, status, expectedVersion) {
      await apiFetch(`/api/v1/rooms/${id}/status`, {
        method: 'PATCH',
        body: { status, expectedVersion },
      });
    },
  };
}

let cachedBridge: DesktopBridge | null = null;

export function getDesktopBridge(): DesktopBridge {
  cachedBridge ??= isTauriRuntime() ? createTauriBridge() : createBrowserPreviewBridge();
  return cachedBridge;
}
