import { z } from 'zod';
import {
  CASH_MOVEMENT_TYPES,
  CASH_SESSION_STATUSES,
  type CashMovementType,
  type CashSessionStatus,
} from '../enums';
import type { CashVarianceStatus } from '../domain/cash';
import { currencyCodeSchema, expectedVersionSchema, paginationQuerySchema } from './common';

export const openCashSessionSchema = z.object({
  openingBalanceCents: z.number().int().min(0, 'El saldo inicial no puede ser negativo.'),
  currencyCode: currencyCodeSchema.optional(),
  openingNotes: z.string().trim().max(500).nullable().optional(),
});

export type OpenCashSessionInput = z.infer<typeof openCashSessionSchema>;

export const recordCashMovementSchema = z.object({
  type: z.enum(CASH_MOVEMENT_TYPES),
  amountCents: z.number().int().min(1, 'El monto debe ser mayor a cero.'),
  description: z.string().trim().min(3, 'Ingresá una descripción breve.').max(240),
  reference: z.string().trim().max(64).nullable().optional(),
});

export type RecordCashMovementInput = z.infer<typeof recordCashMovementSchema>;

export const closeCashSessionSchema = z.object({
  declaredCashCents: z.number().int().min(0, 'El conteo en efectivo no puede ser negativo.'),
  closingNotes: z.string().trim().max(1000).nullable().optional(),
  expectedVersion: expectedVersionSchema,
});

export type CloseCashSessionInput = z.infer<typeof closeCashSessionSchema>;

export const listCashSessionsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(CASH_SESSION_STATUSES).optional(),
});

export type ListCashSessionsQuery = z.infer<typeof listCashSessionsQuerySchema>;

export interface CashMovementDto {
  id: string;
  cashSessionId: string;
  type: CashMovementType;
  amountCents: number;
  currencyCode: string;
  description: string;
  reference: string | null;
  recordedBy: string | null;
  recordedByName: string | null;
  createdAt: string;
}

export interface CashSessionSummaryDto {
  id: string;
  status: CashSessionStatus;
  currencyCode: string;
  openedBy: string | null;
  openedByName: string | null;
  openedAt: string;
  openingBalanceCents: number;
  openingNotes: string | null;
  closedBy: string | null;
  closedByName: string | null;
  closedAt: string | null;
  closingNotes: string | null;
  cashPaymentsCents: number;
  debitPaymentsCents: number;
  creditPaymentsCents: number;
  transferPaymentsCents: number;
  otherPaymentsCents: number;
  nonCashPaymentsCents: number;
  totalPaymentsCents: number;
  pettyIncomeCents: number;
  pettyExpenseCents: number;
  cashDropCents: number;
  expectedCashCents: number;
  declaredCashCents: number | null;
  varianceCashCents: number | null;
  varianceStatus: CashVarianceStatus | null;
  version: number;
}

export interface CashSessionDetailDto extends CashSessionSummaryDto {
  movements: CashMovementDto[];
}
