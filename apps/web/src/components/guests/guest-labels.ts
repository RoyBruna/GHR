import type {
  DocumentType,
  PaymentMethod,
  PaymentStatus,
  ReservationStatus,
  RoomStatus,
  RoomType,
} from '@ghr/shared';
import type { StatusBadgeProps } from '@ghr/ui';

export const ROOM_TYPE_LABELS: Record<RoomType, string> = {
  SINGLE: 'Single',
  DOUBLE: 'Doble',
  TWIN: 'Twin',
  TRIPLE: 'Triple',
  SUITE: 'Suite',
  FAMILY: 'Familiar',
};

export const ROOM_STATUS_LABELS: Record<RoomStatus, string> = {
  AVAILABLE: 'Disponible',
  OCCUPIED: 'Ocupada',
  MAINTENANCE: 'Mantenimiento',
  RESERVED: 'Reservada',
};

export const ROOM_STATUS_TONES: Record<RoomStatus, NonNullable<StatusBadgeProps['tone']>> = {
  AVAILABLE: 'success',
  OCCUPIED: 'info',
  MAINTENANCE: 'danger',
  RESERVED: 'warning',
};

export const RESERVATION_STATUS_LABELS: Record<ReservationStatus, string> = {
  RESERVED: 'Reservada',
  CHECKED_IN: 'Alojado (Check-in)',
  CHECKED_OUT: 'Check-out',
  CANCELLED: 'Cancelada',
  NO_SHOW: 'No-show',
};

export const RESERVATION_STATUS_TONES: Record<
  ReservationStatus,
  NonNullable<StatusBadgeProps['tone']>
> = {
  RESERVED: 'warning',
  CHECKED_IN: 'info',
  CHECKED_OUT: 'neutral',
  CANCELLED: 'danger',
  NO_SHOW: 'danger',
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Efectivo',
  DEBIT: 'Débito',
  CREDIT: 'Crédito',
  TRANSFER: 'Transferencia',
  OTHER: 'Otro',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  PAID: 'Pagado',
  PENDING: 'Pendiente',
  PARTIAL: 'Parcial',
};

export const PAYMENT_STATUS_TONES: Record<PaymentStatus, NonNullable<StatusBadgeProps['tone']>> = {
  PAID: 'success',
  PENDING: 'danger',
  PARTIAL: 'warning',
};

export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  DNI: 'DNI',
  PASSPORT: 'Pasaporte',
  OTHER: 'Otro',
};
