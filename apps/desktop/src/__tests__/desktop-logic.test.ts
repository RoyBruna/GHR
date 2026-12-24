import { describe, expect, it } from 'vitest';
import {
  isLockShortcut,
  isOfflineErrorKind,
  shouldAutoLock,
  validateTerminalConfigInput,
} from '../lib/desktop-logic';

describe('desktop terminal security and lifecycle logic', () => {
  it('blocks database URLs, Neon hosts, embedded credentials, and non-HTTPS production endpoints', () => {
    expect(
      validateTerminalConfigInput(
        {
          apiBaseUrl: 'postgresql://user:pass@ep-demo.neon.tech/neondb',
          deviceName: 'Recepción 1',
          autoLockMinutes: 15,
        },
        true,
      ).valid,
    ).toBe(false);

    expect(
      validateTerminalConfigInput(
        {
          apiBaseUrl: 'https://ep-demo.sa-east-1.aws.neon.tech',
          deviceName: 'Recepción 1',
          autoLockMinutes: 15,
        },
        true,
      ).valid,
    ).toBe(false);

    expect(
      validateTerminalConfigInput(
        {
          apiBaseUrl: 'https://admin:secret@hotel.example.com',
          deviceName: 'Recepción 1',
          autoLockMinutes: 15,
        },
        false,
      ).valid,
    ).toBe(false);

    expect(
      validateTerminalConfigInput(
        {
          apiBaseUrl: 'http://hotel.example.com',
          deviceName: 'Recepción 1',
          autoLockMinutes: 15,
        },
        false,
      ).valid,
    ).toBe(false);

    expect(
      validateTerminalConfigInput(
        {
          apiBaseUrl: 'http://localhost:3000',
          deviceName: 'Recepción Dev',
          autoLockMinutes: 15,
        },
        false,
      ).valid,
    ).toBe(false);

    const devOk = validateTerminalConfigInput(
      {
        apiBaseUrl: 'http://localhost:3000/',
        deviceName: 'Recepción Dev',
        autoLockMinutes: 15,
      },
      true,
    );
    expect(devOk.valid).toBe(true);
    expect(devOk.normalized?.apiBaseUrl).toBe('http://localhost:3000');

    const prodOk = validateTerminalConfigInput(
      {
        apiBaseUrl: 'https://ghr.mihotel.com/api/v1',
        deviceName: 'Recepción Principal',
        autoLockMinutes: 20,
      },
      false,
    );
    expect(prodOk.valid).toBe(true);
    expect(prodOk.normalized?.apiBaseUrl).toBe('https://ghr.mihotel.com');
  });

  it('detects Ctrl+L lock shortcut and enforces inactivity auto-lock bounds', () => {
    expect(isLockShortcut({ ctrlKey: true, metaKey: false, key: 'l' })).toBe(true);
    expect(isLockShortcut({ ctrlKey: false, metaKey: true, key: 'L' })).toBe(true);
    expect(isLockShortcut({ ctrlKey: false, metaKey: false, key: 'l' })).toBe(false);

    const base = 1_700_000_000_000;
    expect(shouldAutoLock(base, base + 14 * 60_000, 15)).toBe(false);
    expect(shouldAutoLock(base, base + 15 * 60_000, 15)).toBe(true);
    expect(shouldAutoLock(base, base + 4 * 60_000, 1)).toBe(false); // clamped to 5 min min
  });

  it('classifies offline transport errors cleanly', () => {
    expect(isOfflineErrorKind('OFFLINE')).toBe(true);
    expect(isOfflineErrorKind('TIMEOUT')).toBe(true);
    expect(isOfflineErrorKind('UNAUTHORIZED')).toBe(false);
  });
});
