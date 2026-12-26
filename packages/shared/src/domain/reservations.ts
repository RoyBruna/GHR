import { TZDate } from '@date-fns/tz';
import type { PaymentStatus, ReservationStatus, RoomStatus } from '../enums';
import { AppError, ERROR_CODES } from '../errors';
import { shiftDateOnly } from './roster';

export const ALLOWED_RESERVATION_TRANSITIONS: Record<
  ReservationStatus,
  readonly ReservationStatus[]
> = {
  RESERVED: ['CHECKED_IN', 'CANCELLED', 'NO_SHOW'],
  CHECKED_IN: ['CHECKED_OUT'],
  CHECKED_OUT: [],
  CANCELLED: [],
  NO_SHOW: [],
};

const RESERVATION_STATUS_LABELS: Record<ReservationStatus, string> = {
  RESERVED: 'Reservada',
  CHECKED_IN: 'Check-in activo',
  CHECKED_OUT: 'Check-out finalizado',
  CANCELLED: 'Cancelada',
  NO_SHOW: 'No-show',
};

const CONFIRMATION_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const CANDIDATE_CARD_REGEX = /\b(?:\d[ -]?){13,19}\b/g;

export function canTransitionReservationStatus(
  from: ReservationStatus,
  to: ReservationStatus,
): boolean {
  return ALLOWED_RESERVATION_TRANSITIONS[from].includes(to);
}

export function assertReservationTransition(from: ReservationStatus, to: ReservationStatus): void {
  if (!canTransitionReservationStatus(from, to)) {
    throw new AppError(
      ERROR_CODES.BUSINESS_RULE_VIOLATION,
      `No es posible pasar una reserva de "${RESERVATION_STATUS_LABELS[from]}" a "${RESERVATION_STATUS_LABELS[to]}".`,
    );
  }
}

export function computePaymentStatus(
  totalAmountCents: number,
  paidAmountCents: number,
): PaymentStatus {
  if (totalAmountCents <= 0) {
    return 'PAID';
  }
  if (paidAmountCents <= 0) {
    return 'PENDING';
  }
  if (paidAmountCents >= totalAmountCents) {
    return 'PAID';
  }
  return 'PARTIAL';
}

function parseDateOnlyUtcMs(dateOnly: string): number {
  if (!DATE_ONLY_REGEX.test(dateOnly)) {
    throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Formato de fecha inválido (YYYY-MM-DD).');
  }
  const [y, m, d] = dateOnly.split('-').map(Number);
  if (!y || !m || !d) {
    throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Fecha inválida.');
  }
  const ms = Date.UTC(y, m - 1, d);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Fecha de calendario inexistente.');
  }
  return ms;
}

export function calculateNights(checkInDate: string, checkOutDate: string): number {
  const startMs = parseDateOnlyUtcMs(checkInDate);
  const endMs = parseDateOnlyUtcMs(checkOutDate);
  const diffDays = Math.round((endMs - startMs) / 86_400_000);
  if (diffDays < 1 || diffDays > 365) {
    throw new AppError(
      ERROR_CODES.BUSINESS_RULE_VIOLATION,
      'La estadía debe tener entre 1 y 365 noches (check-out posterior a check-in).',
    );
  }
  return diffDays;
}

export function generateConfirmationCode(): string {
  const bytes = new Uint8Array(6);
  globalThis.crypto.getRandomValues(bytes);
  let code = '';
  for (const byte of bytes) {
    code += CONFIRMATION_ALPHABET[byte % CONFIRMATION_ALPHABET.length] ?? 'A';
  }
  return `GHR-${code}`;
}

export function normalizeDocumentNumber(raw: string): string {
  return raw
    .trim()
    .replace(/[\s.-]+/g, '')
    .toUpperCase();
}

function passesLuhn(digits: string): boolean {
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    const ch = digits.charCodeAt(i) - 48;
    if (ch < 0 || ch > 9) {
      return false;
    }
    let val = ch;
    if (shouldDouble) {
      val *= 2;
      if (val > 9) val -= 9;
    }
    sum += val;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

// Reject full payment card numbers (PAN) from references and notes to avoid PCI-DSS scope.
export function containsLikelyCardPan(value: string): boolean {
  const matches = value.match(CANDIDATE_CARD_REGEX);
  if (!matches) {
    return false;
  }
  for (const match of matches) {
    const digits = match.replace(/\D/g, '');
    if (digits.length >= 15 && digits.length <= 19) {
      return true;
    }
    if (digits.length >= 13 && digits.length <= 14 && passesLuhn(digits)) {
      return true;
    }
  }
  return false;
}

export function assertCheckInEligibility(input: {
  guestDocumentNumber: string;
  guestAnonymizedAt: Date | null;
  guestsCount: number;
  roomMaxCapacity: number;
  roomStatus: RoomStatus;
}): void {
  if (input.guestAnonymizedAt) {
    throw new AppError(
      ERROR_CODES.BUSINESS_RULE_VIOLATION,
      'No se puede registrar check-in de un huésped anonimizado.',
    );
  }
  const normalizedDoc = normalizeDocumentNumber(input.guestDocumentNumber);
  if (normalizedDoc.length < 4 || normalizedDoc.startsWith('ANON')) {
    throw new AppError(
      ERROR_CODES.BUSINESS_RULE_VIOLATION,
      'Se requiere un documento o pasaporte válido del huésped titular para hacer check-in.',
    );
  }
  if (input.guestsCount > input.roomMaxCapacity) {
    throw new AppError(
      ERROR_CODES.BUSINESS_RULE_VIOLATION,
      `La cantidad de personas (${input.guestsCount}) supera la capacidad máxima de la habitación (${input.roomMaxCapacity}).`,
    );
  }
  if (input.roomStatus === 'MAINTENANCE') {
    throw new AppError(
      ERROR_CODES.BUSINESS_RULE_VIOLATION,
      'La habitación se encuentra en mantenimiento y no admite check-in.',
    );
  }
}

export function computeOccupancyPercent(presentGuests: number, maxGuestCapacity: number): number {
  if (maxGuestCapacity <= 0 || presentGuests <= 0) {
    return 0;
  }
  return Math.round((presentGuests / maxGuestCapacity) * 1000) / 10;
}

export function getHotelDayUtcBounds(
  todayDate: string,
  timeZone: string,
): { dayStartUtc: Date; dayEndUtc: Date } {
  const [y, m, d] = todayDate.split('-').map(Number);
  const startZoned = new TZDate(y ?? 2026, (m ?? 1) - 1, d ?? 1, 0, 0, 0, timeZone);
  const nextDate = shiftDateOnly(todayDate, 1);
  const [ny, nm, nd] = nextDate.split('-').map(Number);
  const endZoned = new TZDate(ny ?? 2026, (nm ?? 1) - 1, nd ?? 1, 0, 0, 0, timeZone);
  return {
    dayStartUtc: new Date(startZoned.getTime()),
    dayEndUtc: new Date(endZoned.getTime()),
  };
}

export function formatMoneyCents(cents: number, currencyCode: string): string {
  const code = currencyCode.trim().toUpperCase() || 'ARS';
  const amount = cents / 100;
  try {
    return new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${code} ${amount.toFixed(2)}`;
  }
}
