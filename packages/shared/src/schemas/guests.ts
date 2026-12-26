import { z } from 'zod';
import { containsLikelyCardPan } from '../domain/reservations';
import {
  DOCUMENT_TYPES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  RESERVATION_STATUSES,
  ROOM_STATUSES,
  ROOM_TYPES,
  type DocumentType,
  type HousekeepingStatus,
  type PaymentMethod,
  type PaymentStatus,
  type ReservationStatus,
  type RoomStatus,
  type RoomType,
} from '../enums';
import {
  currencyCodeSchema,
  expectedVersionSchema,
  paginationQuerySchema,
  uuidSchema,
} from './common';

const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener formato YYYY-MM-DD.');

const nationalitySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, 'Usá código ISO de 2 letras (ej. AR, UY, BR, ES).');

const safeTextWithoutPan = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .refine(
      (val) => !containsLikelyCardPan(val),
      'No ingreses números completos de tarjeta. Registrá solo el método y una referencia corta.',
    );

export const createRoomSchema = z.object({
  roomNumber: z.string().trim().min(1, 'Ingresá el número de habitación.').max(16),
  floorOrWing: z.string().trim().min(1, 'Ingresá el piso o ala.').max(32),
  roomType: z.enum(ROOM_TYPES),
  maxCapacity: z.number().int().min(1).max(12),
  status: z.enum(ROOM_STATUSES).default('AVAILABLE'),
  notes: z.string().trim().max(500).nullable().optional(),
});

export type CreateRoomInput = z.infer<typeof createRoomSchema>;

export const updateRoomSchema = z.object({
  roomNumber: z.string().trim().min(1).max(16).optional(),
  floorOrWing: z.string().trim().min(1).max(32).optional(),
  roomType: z.enum(ROOM_TYPES).optional(),
  maxCapacity: z.number().int().min(1).max(12).optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  expectedVersion: expectedVersionSchema,
});

export type UpdateRoomInput = z.infer<typeof updateRoomSchema>;

export const updateRoomStatusSchema = z.object({
  status: z.enum(ROOM_STATUSES),
  notes: z.string().trim().max(500).nullable().optional(),
  expectedVersion: expectedVersionSchema,
});

export type UpdateRoomStatusInput = z.infer<typeof updateRoomStatusSchema>;

export const listRoomsQuerySchema = z.object({
  status: z.enum(ROOM_STATUSES).optional(),
  roomType: z.enum(ROOM_TYPES).optional(),
  floorOrWing: z.string().trim().max(32).optional(),
  search: z.string().trim().max(40).optional(),
});

export type ListRoomsQuery = z.infer<typeof listRoomsQuerySchema>;

export interface RoomDto {
  id: string;
  roomNumber: string;
  floorOrWing: string;
  roomType: RoomType;
  maxCapacity: number;
  status: RoomStatus;
  housekeepingStatus: HousekeepingStatus;
  notes: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export const createGuestSchema = z.object({
  fullName: z.string().trim().min(2, 'Ingresá el nombre completo.').max(160),
  documentType: z.enum(DOCUMENT_TYPES),
  documentNumber: z.string().trim().min(4, 'Ingresá un documento o pasaporte válido.').max(64),
  nationality: nationalitySchema,
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(255)
    .pipe(z.email('Correo inválido.'))
    .nullable()
    .optional()
    .or(z.literal('')),
  phone: z.string().trim().max(32).nullable().optional(),
  notes: safeTextWithoutPan(1000).nullable().optional(),
});

export type CreateGuestInput = z.infer<typeof createGuestSchema>;

export const updateGuestSchema = z.object({
  fullName: z.string().trim().min(2).max(160).optional(),
  documentType: z.enum(DOCUMENT_TYPES).optional(),
  documentNumber: z.string().trim().min(4).max(64).optional(),
  nationality: nationalitySchema.optional(),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(255)
    .pipe(z.email('Correo inválido.'))
    .nullable()
    .optional()
    .or(z.literal('')),
  phone: z.string().trim().max(32).nullable().optional(),
  notes: safeTextWithoutPan(1000).nullable().optional(),
});

export type UpdateGuestInput = z.infer<typeof updateGuestSchema>;

export const anonymizeGuestSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(10, 'Ingresá el motivo legal u operativo (mín. 10 caracteres).')
    .max(500),
  confirmationPhrase: z.literal('ANONIMIZAR', {
    error: 'Escribí ANONIMIZAR para confirmar la operación irreversible.',
  }),
});

export type AnonymizeGuestInput = z.infer<typeof anonymizeGuestSchema>;

export const listGuestsQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().max(120).optional(),
  nationality: nationalitySchema.optional(),
  includeAnonymized: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export type ListGuestsQuery = z.infer<typeof listGuestsQuerySchema>;

export interface GuestDto {
  id: string;
  fullName: string;
  documentType: DocumentType;
  documentNumber: string;
  nationality: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  anonymizedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const createReservationSchema = z
  .object({
    guestId: uuidSchema,
    roomId: uuidSchema,
    checkInDate: dateOnlySchema,
    checkOutDate: dateOnlySchema,
    guestsCount: z.number().int().min(1).max(12),
    paymentMethod: z.enum(PAYMENT_METHODS),
    paymentMethodDetail: safeTextWithoutPan(120).nullable().optional(),
    totalAmountCents: z.number().int().min(0).max(500_000_000_00),
    initialPaymentCents: z.number().int().min(0).max(500_000_000_00).default(0),
    currencyCode: currencyCodeSchema.optional(),
    paymentReference: safeTextWithoutPan(64).nullable().optional(),
    notes: safeTextWithoutPan(1000).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.checkOutDate <= data.checkInDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['checkOutDate'],
        message: 'La fecha de check-out debe ser posterior al check-in.',
      });
    }
    if (data.initialPaymentCents > data.totalAmountCents) {
      ctx.addIssue({
        code: 'custom',
        path: ['initialPaymentCents'],
        message: 'El pago inicial no puede superar el monto total.',
      });
    }
    if (
      data.paymentMethod === 'OTHER' &&
      (!data.paymentMethodDetail || data.paymentMethodDetail.trim().length < 2)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['paymentMethodDetail'],
        message: 'Especificá el detalle del método de pago.',
      });
    }
  });

export type CreateReservationInput = z.infer<typeof createReservationSchema>;

export const updateReservationSchema = z
  .object({
    roomId: uuidSchema.optional(),
    checkInDate: dateOnlySchema.optional(),
    checkOutDate: dateOnlySchema.optional(),
    guestsCount: z.number().int().min(1).max(12).optional(),
    paymentMethod: z.enum(PAYMENT_METHODS).optional(),
    paymentMethodDetail: safeTextWithoutPan(120).nullable().optional(),
    totalAmountCents: z.number().int().min(0).max(500_000_000_00).optional(),
    paymentReference: safeTextWithoutPan(64).nullable().optional(),
    notes: safeTextWithoutPan(1000).nullable().optional(),
    expectedVersion: expectedVersionSchema,
  })
  .superRefine((data, ctx) => {
    if (data.checkInDate && data.checkOutDate && data.checkOutDate <= data.checkInDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['checkOutDate'],
        message: 'La fecha de check-out debe ser posterior al check-in.',
      });
    }
    if (
      data.paymentMethod === 'OTHER' &&
      data.paymentMethodDetail !== undefined &&
      (!data.paymentMethodDetail || data.paymentMethodDetail.trim().length < 2)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['paymentMethodDetail'],
        message: 'Especificá el detalle del método de pago.',
      });
    }
  });

export type UpdateReservationInput = z.infer<typeof updateReservationSchema>;

export const transitionReservationSchema = z.object({
  expectedVersion: expectedVersionSchema,
  reason: z.string().trim().max(500).optional(),
  documentType: z.enum(DOCUMENT_TYPES).optional(),
  documentNumber: z.string().trim().min(4).max(64).optional(),
  allowDirtyOverride: z.boolean().optional(),
});

export type TransitionReservationInput = z.infer<typeof transitionReservationSchema>;

export const recordPaymentSchema = z
  .object({
    amountCents: z.number().int().min(1, 'El monto debe ser mayor a cero.').max(500_000_000_00),
    paymentMethod: z.enum(PAYMENT_METHODS),
    paymentMethodDetail: safeTextWithoutPan(120).nullable().optional(),
    reference: safeTextWithoutPan(64).nullable().optional(),
    currencyCode: currencyCodeSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.paymentMethod === 'OTHER' &&
      (!data.paymentMethodDetail || data.paymentMethodDetail.trim().length < 2)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['paymentMethodDetail'],
        message: 'Especificá el detalle del método de pago.',
      });
    }
  });

export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;

export const listReservationsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(RESERVATION_STATUSES).optional(),
  paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
  roomId: uuidSchema.optional(),
  nationality: nationalitySchema.optional(),
  from: dateOnlySchema.optional(),
  to: dateOnlySchema.optional(),
  search: z.string().trim().max(120).optional(),
  currentOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export type ListReservationsQuery = z.infer<typeof listReservationsQuerySchema>;

export interface ReservationPaymentDto {
  id: string;
  reservationId: string;
  amountCents: number;
  currencyCode: string;
  paymentMethod: PaymentMethod;
  paymentMethodDetail: string | null;
  reference: string | null;
  receivedAt: string;
  recordedBy: string | null;
  recordedByName: string | null;
}

export interface ReservationDto {
  id: string;
  confirmationCode: string;
  guestId: string;
  guestFullName: string;
  guestNationality: string;
  guestDocumentType: DocumentType;
  guestDocumentNumber: string;
  guestAnonymizedAt: string | null;
  roomId: string;
  roomNumber: string;
  roomType: RoomType;
  roomFloorOrWing: string;
  roomMaxCapacity: number;
  roomStatus: RoomStatus;
  checkInDate: string;
  checkOutDate: string;
  actualCheckInAt: string | null;
  actualCheckOutAt: string | null;
  guestsCount: number;
  companionsCount: number;
  status: ReservationStatus;
  paymentMethod: PaymentMethod;
  paymentMethodDetail: string | null;
  paymentStatus: PaymentStatus;
  totalAmountCents: number;
  paidAmountCents: number;
  currencyCode: string;
  paymentReference: string | null;
  notes: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ReservationDetailDto extends ReservationDto {
  payments: ReservationPaymentDto[];
}

export interface OccupancyDashboardDto {
  date: string;
  timezone: string;
  currencyCode: string;
  maxGuestCapacity: number;
  configuredTotalRooms: number;
  presentGuests: number;
  occupancyPercent: number;
  activeReservationsCount: number;
  rooms: {
    totalCatalogRooms: number;
    occupied: number;
    available: number;
    maintenance: number;
    reserved: number;
  };
  today: {
    arrivalsPending: number;
    departuresPending: number;
    checkInsCompleted: number;
    checkOutsCompleted: number;
  };
  todayRevenue: {
    totalCents: number;
    byMethod: Record<PaymentMethod, number>;
  } | null;
  todayMovements: ReservationDto[];
  upcomingNext7Days: ReservationDto[];
}
