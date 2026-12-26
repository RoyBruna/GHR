import pino, { type Logger } from 'pino';

export const logger: Logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
  redact: {
    paths: [
      'password',
      'passwordHash',
      'token',
      'refreshToken',
      'accessToken',
      'csrfToken',
      'cookie',
      'authorization',
      'documentNumber',
      '*.password',
      '*.passwordHash',
      '*.token',
      '*.refreshToken',
      '*.cookie',
      '*.authorization',
      '*.documentNumber',
    ],
    censor: '[REDACTED]',
  },
  base: { service: 'ghr-core' },
  timestamp: pino.stdTimeFunctions.isoTime,
});

export function createRequestLogger(requestId: string): Logger {
  return logger.child({ requestId });
}
