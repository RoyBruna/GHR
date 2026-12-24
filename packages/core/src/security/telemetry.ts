export interface SentryDsnConfig {
  endpoint: string;
  publicKey: string;
}

export interface TelemetryErrorContext {
  requestId: string;
  path: string;
  method?: string;
  statusCode?: number;
  dsn?: string;
  environment?: string;
}

const SENSITIVE_KEY_PATTERN =
  /pass(word)?|token|secret|cookie|authorization|session|card|pan|cvv|document|passport|email|phone|database_url/i;

const INLINE_SECRET_PATTERNS: readonly RegExp[] = [
  /postgres(?:ql)?:\/\/[^\s"'<>]+/gi,
  /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi,
  /\bnpg_[A-Za-z0-9_-]+/g,
];

const MAX_SCRUB_DEPTH = 6;
const TELEMETRY_TIMEOUT_MS = 2500;

function scrubString(input: string): string {
  let sanitized = input;
  for (const pattern of INLINE_SECRET_PATTERNS) {
    sanitized = sanitized.replace(pattern, '[REDACTED]');
  }
  return sanitized;
}

function scrubRecursive(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (typeof value === 'string') {
    return scrubString(value);
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (depth >= MAX_SCRUB_DEPTH) {
    return '[TRUNCATED]';
  }
  if (seen.has(value)) {
    return '[CIRCULAR]';
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => scrubRecursive(item, depth + 1, seen));
  }

  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SENSITIVE_KEY_PATTERN.test(key)
      ? '[REDACTED]'
      : scrubRecursive(entry, depth + 1, seen);
  }
  return out;
}

export function scrubTelemetryPayload(value: unknown): unknown {
  return scrubRecursive(value, 0, new WeakSet());
}

export function parseSentryDsn(dsn: string): SentryDsnConfig | null {
  const trimmed = dsn.trim();
  if (!trimmed) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const publicKey = parsed.username.trim();
  const segments = parsed.pathname.split('/').filter((segment) => segment.length > 0);
  const projectId = segments.pop();
  if (!publicKey || !projectId || !/^\d+$/.test(projectId)) {
    return null;
  }

  const basePath = segments.length > 0 ? `/${segments.join('/')}` : '';
  return {
    endpoint: `${parsed.origin}${basePath}/api/${projectId}/envelope/`,
    publicKey,
  };
}

function buildErrorEnvelope(
  error: unknown,
  context: TelemetryErrorContext,
): { eventId: string; body: string } {
  const eventId = crypto.randomUUID().replaceAll('-', '');
  const errorName = error instanceof Error ? scrubString(error.name) : 'UnhandledError';
  const rawMessage = error instanceof Error ? error.message : String(error);
  const message = scrubString(rawMessage);
  const timestamp = new Date().toISOString();

  const header = {
    event_id: eventId,
    sent_at: timestamp,
    sdk: { name: 'ghr-telemetry', version: '1.0.0' },
  };

  const eventPayload = scrubTelemetryPayload({
    event_id: eventId,
    timestamp,
    platform: 'node',
    level: 'error',
    environment: context.environment ?? 'production',
    logger: 'ghr-web-api',
    exception: {
      values: [
        {
          type: errorName,
          value: message,
        },
      ],
    },
    tags: {
      request_id: context.requestId,
      http_status: String(context.statusCode ?? 500),
      http_method: context.method ?? 'UNKNOWN',
    },
    request: {
      method: context.method ?? 'UNKNOWN',
      url: context.path,
    },
  });

  const itemHeader = { type: 'event' };
  const body = `${JSON.stringify(header)}\n${JSON.stringify(itemHeader)}\n${JSON.stringify(eventPayload)}`;
  return { eventId, body };
}

export async function reportServerException(
  error: unknown,
  context: TelemetryErrorContext,
): Promise<void> {
  if (!context.dsn) {
    return;
  }

  const parsedDsn = parseSentryDsn(context.dsn);
  if (!parsedDsn) {
    return;
  }

  try {
    const { body } = buildErrorEnvelope(error, context);
    const authHeader = `Sentry sentry_version=7, sentry_client=ghr-telemetry/1.0.0, sentry_key=${parsedDsn.publicKey}`;
    await fetch(parsedDsn.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-sentry-envelope',
        'X-Sentry-Auth': authHeader,
      },
      body,
      signal: AbortSignal.timeout(TELEMETRY_TIMEOUT_MS),
    });
  } catch {
    // Telemetry delivery failures must never disrupt API error responses.
  }
}
