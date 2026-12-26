import { describe, expect, it } from 'vitest';
import {
  assertCashCloseNotesValid,
  calculateCashRegisterTotals,
  classifyCashVariance,
} from '../cash';

describe('Cash register domain logic', () => {
  it('computes expected cash and payment totals accurately', () => {
    const totals = calculateCashRegisterTotals({
      openingBalanceCents: 100000,
      cashPaymentsCents: 50000,
      debitPaymentsCents: 30000,
      creditPaymentsCents: 40000,
      transferPaymentsCents: 20000,
      otherPaymentsCents: 10000,
      pettyIncomeCents: 5000,
      pettyExpenseCents: 12000,
      cashDropCents: 40000,
    });

    expect(totals.nonCashPaymentsCents).toBe(100000);
    expect(totals.totalPaymentsCents).toBe(150000);
    expect(totals.expectedCashCents).toBe(103000);
  });

  it('classifies variance and requires justification when non-zero', () => {
    expect(classifyCashVariance(0)).toBe('EXACT');
    expect(classifyCashVariance(500)).toBe('OVERAGE');
    expect(classifyCashVariance(-500)).toBe('SHORTAGE');

    expect(() => assertCashCloseNotesValid(0, '')).not.toThrow();
    expect(() => assertCashCloseNotesValid(-100, '')).toThrow();
    expect(() => assertCashCloseNotesValid(200, 'abc')).toThrow();
    expect(() => assertCashCloseNotesValid(-100, 'Faltante por vuelto')).not.toThrow();
  });
});
