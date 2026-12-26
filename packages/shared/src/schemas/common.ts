import { z } from 'zod';
import { isValidIanaTimeZone } from '../domain/datetime';

export const uuidSchema = z.uuid('Identificador UUID inválido.');

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(255, 'El correo no puede superar los 255 caracteres.')
  .pipe(z.email('Ingresá un correo electrónico válido.'));

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const expectedVersionSchema = z.number().int().min(1);

export const hexColorSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, 'El color debe ser un código hexadecimal válido (#RRGGBB).');

export const currencyCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'El código de moneda debe seguir ISO 4217 (ej. ARS, USD).');

export const ianaTimeZoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine(isValidIanaTimeZone, 'Zona horaria IANA inválida.');

export interface PaginatedResult<T> {
  items: T[];
  pagination: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
}
