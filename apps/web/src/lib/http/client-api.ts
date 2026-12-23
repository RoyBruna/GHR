'use client';

import type { ErrorCode, ErrorDetails } from '@ghr/shared';

export class ClientApiError extends Error {
  public readonly code: ErrorCode;
  public readonly status: number;
  public readonly details?: ErrorDetails;
  public readonly requestId?: string;

  constructor(
    code: ErrorCode,
    message: string,
    status: number,
    details?: ErrorDetails,
    requestId?: string,
  ) {
    super(message);
    this.name = 'ClientApiError';
    this.code = code;
    this.status = status;
    this.details = details;
    this.requestId = requestId;
  }
}

let inMemoryCsrfToken: string | null = null;

export function setClientCsrfToken(token: string | null): void {
  inMemoryCsrfToken = token;
}

export function getClientCsrfToken(): string | null {
  return inMemoryCsrfToken;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  idempotencyKey?: string;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (method !== 'GET' && inMemoryCsrfToken) {
    headers['X-CSRF-Token'] = inMemoryCsrfToken;
  }

  if (method !== 'GET' && options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }

  const response = await fetch(path, {
    method,
    headers,
    credentials: 'same-origin',
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const payload = (await response.json().catch(() => null)) as
    | {
        error?: {
          code: ErrorCode;
          message: string;
          details?: ErrorDetails;
          requestId?: string;
        };
      }
    | T
    | null;

  if (!response.ok) {
    const err =
      payload && typeof payload === 'object' && 'error' in payload ? payload.error : undefined;
    throw new ClientApiError(
      err?.code ?? 'INTERNAL_ERROR',
      err?.message ?? 'Error al comunicarse con el servidor.',
      response.status,
      err?.details,
      err?.requestId,
    );
  }

  return payload as T;
}

export async function apiUploadFile<T>(path: string, formData: FormData): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (inMemoryCsrfToken) {
    headers['X-CSRF-Token'] = inMemoryCsrfToken;
  }

  const response = await fetch(path, {
    method: 'POST',
    headers,
    credentials: 'same-origin',
    body: formData,
  });

  const payload = (await response.json().catch(() => null)) as
    | {
        error?: {
          code: ErrorCode;
          message: string;
          details?: ErrorDetails;
          requestId?: string;
        };
      }
    | T
    | null;

  if (!response.ok) {
    const err =
      payload && typeof payload === 'object' && 'error' in payload ? payload.error : undefined;
    throw new ClientApiError(
      err?.code ?? 'INTERNAL_ERROR',
      err?.message ?? 'Error al subir el archivo adjunto.',
      response.status,
      err?.details,
      err?.requestId,
    );
  }

  return payload as T;
}
