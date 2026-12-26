import fs from 'node:fs';
import { defineConfig } from '@playwright/test';

const windowsEdgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const resolvedChannel =
  process.env.PLAYWRIGHT_BROWSER_CHANNEL ??
  (!process.env.CI && process.platform === 'win32' && fs.existsSync(windowsEdgePath)
    ? 'msedge'
    : undefined);

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...(resolvedChannel ? { channel: resolvedChannel } : {}),
  },
});
