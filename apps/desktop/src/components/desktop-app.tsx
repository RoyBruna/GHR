import type { ReceptionTodayDto, RoomStatus } from '@ghr/shared';
import { relaunch } from '@tauri-apps/plugin-process';
import { check as checkForAppUpdate } from '@tauri-apps/plugin-updater';
import {
  Component,
  type ErrorInfo,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  DesktopBridgeError,
  type DesktopSessionState,
  getDesktopBridge,
} from '../lib/desktop-bridge';
import {
  isLockShortcut,
  isOfflineErrorKind,
  shouldAutoLock,
  type TerminalConfig,
} from '../lib/desktop-logic';
import { DesktopLoginView } from './desktop-login-view';
import { OperatorLockOverlay } from './operator-lock-overlay';
import { ReceptionTodayView } from './reception-today-view';
import { ServerConfigModal } from './server-config-modal';

interface ErrorBoundaryState {
  hasError: boolean;
}

class DesktopErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error rendering is contained here so reception terminal never exits abruptly.
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F8F9FA] p-6">
          <div className="max-w-md rounded-[4px] border border-[#FECACA] bg-white p-6">
            <h1 className="text-[16px] font-semibold text-[#991B1B]">
              Error inesperado en la interfaz
            </h1>
            <p className="mt-2 text-[13px] text-[#4B5563]">
              La terminal capturó una excepción para evitar el cierre del programa. Recargá la vista
              para continuar operando.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 h-9 rounded-[4px] bg-[#1E3A5F] px-4 text-[13px] font-medium text-white hover:bg-[#162C47]"
            >
              Recargar terminal
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const DEFAULT_CONFIG: TerminalConfig = {
  apiBaseUrl: import.meta.env.DEV ? 'http://localhost:3000' : 'https://ghr.ejemplo.com',
  deviceName: 'Recepción Principal',
  autoLockMinutes: 15,
};

function DesktopShell() {
  const bridge = getDesktopBridge();
  const [phase, setPhase] = useState<'LOADING' | 'LOGIN' | 'ACTIVE'>('LOADING');
  const [config, setConfig] = useState<TerminalConfig>(DEFAULT_CONFIG);
  const [showConfig, setShowConfig] = useState(false);

  const [session, setSession] = useState<DesktopSessionState | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [todayData, setTodayData] = useState<ReceptionTodayDto | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [offline, setOffline] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const [lockReason, setLockReason] = useState<'manual' | 'inactivity' | null>(null);
  const [updateAvailable, setUpdateAvailable] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);

  const lastActivityRef = useRef<number>(Date.now());

  const loadToday = useCallback(async () => {
    setLoadingData(true);
    try {
      const dto = await bridge.fetchReceptionToday();
      setTodayData(dto);
      setOffline(false);
      setDataError(null);
    } catch (err: unknown) {
      if (err instanceof DesktopBridgeError) {
        if (err.code === 'UNAUTHORIZED') {
          setSession(null);
          setTodayData(null);
          setLockReason(null);
          setLoginError('Tu sesión expiró. Volvé a iniciar sesión.');
          setPhase('LOGIN');
          return;
        }
        if (isOfflineErrorKind(err.code)) {
          setOffline(true);
          return;
        }
        setDataError(err.message);
      } else {
        setDataError('No se pudo actualizar la vista de recepción.');
      }
    } finally {
      setLoadingData(false);
    }
  }, [bridge]);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const cfg = await bridge.getTerminalConfig();
        if (!controller.signal.aborted) setConfig(cfg);
      } catch {
        // Keep safe defaults until user configures server URL.
      }
      try {
        const restored = await bridge.restoreSession();
        if (controller.signal.aborted) return;
        if (restored) {
          setSession(restored);
          setPhase('ACTIVE');
        } else {
          setPhase('LOGIN');
        }
      } catch {
        if (!controller.signal.aborted) setPhase('LOGIN');
      }
    })();
    return () => {
      controller.abort();
    };
  }, [bridge]);

  useEffect(() => {
    if (phase !== 'ACTIVE') return;
    void loadToday();
    const intervalMs = offline ? 15_000 : 30_000;
    const timer = window.setInterval(() => {
      void loadToday();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [phase, offline, loadToday]);

  useEffect(() => {
    if (phase !== 'ACTIVE') return;

    const recordActivity = () => {
      lastActivityRef.current = Date.now();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isLockShortcut(event)) {
        event.preventDefault();
        setLockReason('manual');
        return;
      }
      recordActivity();
    };

    window.addEventListener('mousemove', recordActivity);
    window.addEventListener('mousedown', recordActivity);
    window.addEventListener('keydown', handleKeyDown);

    const idleCheck = window.setInterval(() => {
      if (
        lockReason === null &&
        shouldAutoLock(lastActivityRef.current, Date.now(), config.autoLockMinutes)
      ) {
        setLockReason('inactivity');
      }
    }, 10_000);

    return () => {
      window.removeEventListener('mousemove', recordActivity);
      window.removeEventListener('mousedown', recordActivity);
      window.removeEventListener('keydown', handleKeyDown);
      window.clearInterval(idleCheck);
    };
  }, [phase, lockReason, config.autoLockMinutes]);

  async function handleLogin(email: string, password: string) {
    setLoggingIn(true);
    setLoginError(null);
    try {
      const created = await bridge.login({ email, password });
      lastActivityRef.current = Date.now();
      setSession(created);
      setLockReason(null);
      setOffline(false);
      setDataError(null);
      setPhase('ACTIVE');
    } catch (err: unknown) {
      setLoginError(
        err instanceof DesktopBridgeError
          ? err.message
          : 'No se pudo iniciar sesión en el servidor.',
      );
    } finally {
      setLoggingIn(false);
    }
  }

  async function handleLogout() {
    try {
      await bridge.logout();
    } catch {
      // Clear local session state even if network is unavailable.
    }
    setSession(null);
    setTodayData(null);
    setLockReason(null);
    setOffline(false);
    setDataError(null);
    setPhase('LOGIN');
  }

  async function handleCheckUpdate() {
    if (!bridge.isTauri) {
      setDataError('Las actualizaciones firmadas solo aplican en la app Windows instalada.');
      return;
    }
    setUpdating(true);
    try {
      const found = await checkForAppUpdate();
      if (found) {
        setUpdateAvailable(found.version);
      } else {
        setDataError(null);
      }
    } catch {
      setDataError('No se pudo verificar actualizaciones firmadas en este momento.');
    } finally {
      setUpdating(false);
    }
  }

  async function handleInstallUpdate() {
    if (!bridge.isTauri) return;
    setUpdating(true);
    try {
      const found = await checkForAppUpdate();
      if (found) {
        await found.downloadAndInstall();
        await relaunch();
      }
    } catch {
      setDataError('Falló la instalación de la actualización firmada.');
    } finally {
      setUpdating(false);
    }
  }

  async function handleRoomToggle(roomId: string, status: RoomStatus, expectedVersion: number) {
    await bridge.updateRoomStatus(roomId, status, expectedVersion);
    await loadToday();
  }

  if (phase === 'LOADING') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F9FA] text-[13px] text-[#4B5563]">
        Iniciando terminal GHR Recepción...
      </div>
    );
  }

  if (phase === 'LOGIN' || !session) {
    return (
      <>
        <DesktopLoginView
          config={config}
          error={loginError}
          submitting={loggingIn}
          onLogin={handleLogin}
          onOpenConfig={() => setShowConfig(true)}
        />
        <ServerConfigModal
          open={showConfig}
          config={config}
          allowLocalHttp={import.meta.env.DEV}
          onClose={() => setShowConfig(false)}
          onSave={async (next) => {
            const saved = await bridge.saveTerminalConfig(next);
            setConfig(saved);
          }}
        />
      </>
    );
  }

  return (
    <>
      <ReceptionTodayView
        user={session.user}
        deviceName={session.deviceName}
        data={todayData}
        loading={loadingData}
        offline={offline}
        error={dataError}
        updateAvailableVersion={updateAvailable}
        updating={updating}
        onRefresh={() => void loadToday()}
        onCheckUpdate={() => void handleCheckUpdate()}
        onInstallUpdate={() => void handleInstallUpdate()}
        onLock={() => setLockReason('manual')}
        onLogout={() => void handleLogout()}
        onCheckIn={async (id, expectedVersion) => {
          await bridge.checkInReservation(id, expectedVersion);
          await loadToday();
        }}
        onCheckOut={async (id, expectedVersion) => {
          await bridge.checkOutReservation(id, expectedVersion);
          await loadToday();
        }}
        onToggleRoomMaintenance={handleRoomToggle}
      />

      {lockReason && (
        <OperatorLockOverlay
          operatorName={session.user.fullName}
          operatorEmail={session.user.email}
          reason={lockReason}
          onUnlock={async (password) => {
            const ok = await bridge.verifyUnlockPassword(password);
            if (ok) {
              lastActivityRef.current = Date.now();
              setLockReason(null);
            }
            return ok;
          }}
          onSwitchOperator={handleLogout}
        />
      )}
    </>
  );
}

export function DesktopApp() {
  return (
    <DesktopErrorBoundary>
      <DesktopShell />
    </DesktopErrorBoundary>
  );
}
