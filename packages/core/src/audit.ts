import { type AuditRecordInput, auditRepository, type DbExecutor } from '@ghr/db';

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'token',
  'refreshtoken',
  'accesstoken',
  'csrftoken',
  'secret',
  'cookie',
  'authorization',
]);

function sanitizeMetadata(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sanitizeMetadata);
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeMetadata(v);
      }
    }
    return out;
  }
  return value;
}

export async function recordAudit(db: DbExecutor, input: AuditRecordInput): Promise<void> {
  await auditRepository.append(db, {
    ...input,
    metadata: sanitizeMetadata(input.metadata ?? {}) as Record<string, unknown>,
  });
}
