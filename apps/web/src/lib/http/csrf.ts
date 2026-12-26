import { verifyCsrfToken } from '@ghr/core';
import { AppError, ERROR_CODES } from '@ghr/shared';
import type { NextRequest } from 'next/server';
import { getServerEnv } from '../env';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function assertValidOrigin(request: NextRequest): void {
  if (!MUTATING_METHODS.has(request.method.toUpperCase())) {
    return;
  }

  const expectedOrigin = new URL(getServerEnv().APP_ORIGIN).origin;
  const originHeader = request.headers.get('origin');
  const refererHeader = request.headers.get('referer');

  if (originHeader) {
    if (originHeader !== expectedOrigin) {
      throw new AppError(ERROR_CODES.CSRF_INVALID, 'Origen de solicitud no autorizado.');
    }
    return;
  }

  if (refererHeader) {
    try {
      const refererOrigin = new URL(refererHeader).origin;
      if (refererOrigin === expectedOrigin) {
        return;
      }
    } catch {
      throw new AppError(ERROR_CODES.CSRF_INVALID, 'Encabezado Referer inválido.');
    }
  }

  throw new AppError(ERROR_CODES.CSRF_INVALID, 'Falta encabezado de origen válido.');
}

export function assertValidCsrfToken(request: NextRequest, sessionId: string): void {
  if (!MUTATING_METHODS.has(request.method.toUpperCase())) {
    return;
  }

  assertValidOrigin(request);

  const csrfToken = request.headers.get('x-csrf-token');
  if (!csrfToken || !verifyCsrfToken(csrfToken, sessionId, getServerEnv().AUTH_CSRF_SECRET)) {
    throw new AppError(
      ERROR_CODES.CSRF_INVALID,
      'Token CSRF inválido o faltante. Recargá la página e intentá nuevamente.',
    );
  }
}
