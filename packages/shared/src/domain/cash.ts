import { AppError, ERROR_CODES } from '../errors';

export type CashVarianceStatus = 'EXACT' | 'OVERAGE' | 'SHORTAGE';

export interface CashCalculationInput {
  openingBalanceCents: number;
  cashPaymentsCents: number;
  debitPaymentsCents: number;
  creditPaymentsCents: number;
  transferPaymentsCents: number;
  otherPaymentsCents: number;
  pettyIncomeCents: number;
  pettyExpenseCents: number;
  cashDropCents: number;
}

export interface CashRegisterTotals extends CashCalculationInput {
  nonCashPaymentsCents: number;
  totalPaymentsCents: number;
  expectedCashCents: number;
}

export function calculateCashRegisterTotals(input: CashCalculationInput): CashRegisterTotals {
  const nonCashPaymentsCents =
    input.debitPaymentsCents +
    input.creditPaymentsCents +
    input.transferPaymentsCents +
    input.otherPaymentsCents;
  const totalPaymentsCents = input.cashPaymentsCents + nonCashPaymentsCents;
  const expectedCashCents =
    input.openingBalanceCents +
    input.cashPaymentsCents +
    input.pettyIncomeCents -
    input.pettyExpenseCents -
    input.cashDropCents;

  return {
    ...input,
    nonCashPaymentsCents,
    totalPaymentsCents,
    expectedCashCents,
  };
}

export function classifyCashVariance(varianceCashCents: number): CashVarianceStatus {
  if (varianceCashCents === 0) {
    return 'EXACT';
  }
  return varianceCashCents > 0 ? 'OVERAGE' : 'SHORTAGE';
}

export function assertCashCloseNotesValid(
  varianceCashCents: number,
  closingNotes?: string | null,
): void {
  if (varianceCashCents === 0) {
    return;
  }
  const trimmed = closingNotes?.trim() ?? '';
  if (trimmed.length < 5) {
    const label = varianceCashCents > 0 ? 'sobrante' : 'faltante';
    throw new AppError(
      ERROR_CODES.VALIDATION_ERROR,
      `Debés ingresar una observación de cierre (mín. 5 caracteres) para justificar el ${label} de caja.`,
    );
  }
}
