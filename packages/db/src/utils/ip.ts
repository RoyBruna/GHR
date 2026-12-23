import { isIP } from 'node:net';

export function sanitizeIpAddress(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const first = raw.split(',')[0]?.trim() ?? '';
  if (!first) {
    return null;
  }
  if (isIP(first) !== 0) {
    return first;
  }
  return null;
}
