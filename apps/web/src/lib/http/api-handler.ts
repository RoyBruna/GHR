import {
  type AuthenticatedSession,
  authenticateSessionUseCase,
  createRequestLogger,
  reportServerException,
  type RequestMeta,
} from '@ghr/core';
import { AppError, ERROR_CODES, generateUuidV7, toPublicErrorResponse } from '@ghr/shared';
import { type NextRequest, NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { getCoreDeps } from '../runtime';
import { readSessionTokenFromRequest } from './cookies';
import { assertValidCsrfToken, assertValidOrigin } from './csrf';

export interface ApiContext {
  request: NextRequest;
  meta: RequestMeta;
  session: AuthenticatedSession | null;
  transport: 'COOKIE' | 'BEARER' | null;
}

export interface ApiHandlerOptions {
  auth: 'required' | 'optional' | 'none';
  enforceOriginOnPublicMutation?: boolean;
}

function extractClientIp(request: NextRequest): string | null {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0]?.trim() ?? null;
  }
  return request.headers.get('x-real-ip');
}

function normalizeError(error: unknown): unknown {
  if (error instanceof ZodError) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of error.issues) {
      const key = issue.path.join('.') || '_root';
      const existing = fieldErrors[key] ?? [];
      existing.push(issue.message);
      fieldErrors[key] = existing;
    }
    return new AppError(ERROR_CODES.VALIDATION_ERROR, 'Revisá los campos ingresados.', {
      fieldErrors,
    });
  }
  return error;
}

export async function parseJsonBody<T>(
  request: NextRequest,
  schema: { parse: (v: unknown) => T },
): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new AppError(
      ERROR_CODES.VALIDATION_ERROR,
      'El cuerpo de la solicitud no es un JSON válido.',
    );
  }
  return schema.parse(raw);
}

export function createApiHandler<P extends Record<string, string> = Record<string, string>>(
  options: ApiHandlerOptions,
  handler: (ctx: ApiContext, params: P) => Promise<NextResponse>,
) {
  return async (
    request: NextRequest,
    routeContext: { params: Promise<P> },
  ): Promise<NextResponse> => {
    const requestId = request.headers.get('x-request-id') ?? generateUuidV7();
    const reqLog = createRequestLogger(requestId);
    const meta: RequestMeta = {
      requestId,
      ipAddress: extractClientIp(request),
      userAgent: request.headers.get('user-agent'),
    };

    try {
      const { token, transport } = readSessionTokenFromRequest(request);
      let session: AuthenticatedSession | null = null;

      if (options.auth !== 'none' && token) {
        session = await authenticateSessionUseCase(getCoreDeps(), token);
      }

      if (options.auth === 'required' && !session) {
        throw new AppError(ERROR_CODES.UNAUTHORIZED, 'Tu sesión expiró o no iniciaste sesión.');
      }

      if (session && transport === 'COOKIE') {
        assertValidCsrfToken(request, session.sessionId);
      } else if (options.enforceOriginOnPublicMutation && transport !== 'BEARER') {
        assertValidOrigin(request);
      }

      const params = await routeContext.params;
      const response = await handler({ request, meta, session, transport }, params);
      response.headers.set('x-request-id', requestId);
      response.headers.set('Cache-Control', 'no-store');
      return response;
    } catch (rawError: unknown) {
      const error = normalizeError(rawError);
      const { status, body } = toPublicErrorResponse(error, requestId);

      if (status >= 500) {
        reqLog.error({ err: rawError, path: request.nextUrl.pathname }, 'Unhandled API error');
        void reportServerException(rawError, {
          requestId,
          path: request.nextUrl.pathname,
          method: request.method,
          statusCode: status,
          dsn: process.env.SENTRY_DSN,
          environment: process.env.NODE_ENV,
        });
      } else {
        reqLog.warn(
          { code: body.error.code, status, path: request.nextUrl.pathname },
          'API request rejected',
        );
      }

      const response = NextResponse.json(body, { status });
      response.headers.set('x-request-id', requestId);
      response.headers.set('Cache-Control', 'no-store');

      if (body.error.code === ERROR_CODES.RATE_LIMITED && body.error.details?.retryAfterSeconds) {
        response.headers.set('Retry-After', String(body.error.details.retryAfterSeconds));
      }
      return response;
    }
  };
}
