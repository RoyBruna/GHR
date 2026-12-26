import { validateDesktopApiUrl } from '@ghr/shared';

export interface TerminalConfig {
  apiBaseUrl: string;
  deviceName: string;
  autoLockMinutes: number;
}

export function isLockShortcut(event: {
  ctrlKey: boolean;
  metaKey: boolean;
  key: string;
}): boolean {
  return (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'l';
}

export function shouldAutoLock(
  lastActivityMs: number,
  nowMs: number,
  autoLockMinutes: number,
): boolean {
  const safeMinutes = Math.min(60, Math.max(5, autoLockMinutes));
  return nowMs - lastActivityMs >= safeMinutes * 60_000;
}

export function isOfflineErrorKind(code: string | undefined): boolean {
  return code === 'OFFLINE' || code === 'NETWORK_ERROR' || code === 'TIMEOUT';
}

export function validateTerminalConfigInput(
  input: TerminalConfig,
  allowLocalHttp: boolean,
): { valid: boolean; normalized?: TerminalConfig; error?: string } {
  const urlCheck = validateDesktopApiUrl(input.apiBaseUrl, allowLocalHttp);
  if (!urlCheck.valid || !urlCheck.normalizedUrl) {
    return { valid: false, error: urlCheck.reason ?? 'URL de servidor inválida.' };
  }

  const deviceName = input.deviceName.trim();
  if (deviceName.length < 2 || deviceName.length > 120) {
    return {
      valid: false,
      error: 'El nombre del puesto debe tener entre 2 y 120 caracteres.',
    };
  }

  const minutes = Math.round(input.autoLockMinutes);
  if (!Number.isFinite(minutes) || minutes < 5 || minutes > 60) {
    return {
      valid: false,
      error: 'El bloqueo automático debe configurarse entre 5 y 60 minutos.',
    };
  }

  return {
    valid: true,
    normalized: {
      apiBaseUrl: urlCheck.normalizedUrl,
      deviceName,
      autoLockMinutes: minutes,
    },
  };
}
