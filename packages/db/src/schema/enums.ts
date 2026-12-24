import { pgEnum } from 'drizzle-orm/pg-core';

export const userRoleEnum = pgEnum('user_role', ['OWNER', 'MANAGER', 'EMPLOYEE']);

export const userStatusEnum = pgEnum('user_status', ['INVITED', 'ACTIVE', 'DISABLED']);

export const clientTypeEnum = pgEnum('client_type', ['WEB', 'DESKTOP']);

export const authTokenPurposeEnum = pgEnum('auth_token_purpose', ['INVITATION', 'PASSWORD_RESET']);

export const shiftStatusEnum = pgEnum('shift_status', [
  'SCHEDULED',
  'CONFIRMED',
  'COVERED',
  'SWAP_PENDING',
  'ABSENT',
]);

export const shiftChangeTypeEnum = pgEnum('shift_change_type', [
  'CREATED',
  'UPDATED',
  'REASSIGNED',
  'STATUS_CHANGED',
  'DELETED',
]);

export const requestTypeEnum = pgEnum('request_type', [
  'SHIFT_SWAP',
  'SHIFT_COVER',
  'LEAVE',
  'BIRTHDAY',
  'AVAILABILITY',
  'UNAVAILABILITY',
  'PERSONAL_EVENT',
]);

export const requestStatusEnum = pgEnum('request_status', [
  'PENDING',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
]);

export const notificationTypeEnum = pgEnum('notification_type', [
  'REQUEST_CREATED',
  'REQUEST_STATUS_CHANGED',
  'REPORT_FOLLOW_UP',
  'SHIFT_ASSIGNED',
  'SHIFT_CHANGED',
  'ROSTER_CONFLICT',
]);

export const roomTypeEnum = pgEnum('room_type', [
  'SINGLE',
  'DOUBLE',
  'TWIN',
  'TRIPLE',
  'SUITE',
  'FAMILY',
]);

export const roomStatusEnum = pgEnum('room_status', [
  'AVAILABLE',
  'OCCUPIED',
  'MAINTENANCE',
  'RESERVED',
]);

export const reservationStatusEnum = pgEnum('reservation_status', [
  'RESERVED',
  'CHECKED_IN',
  'CHECKED_OUT',
  'CANCELLED',
  'NO_SHOW',
]);

export const paymentMethodEnum = pgEnum('payment_method', [
  'CASH',
  'DEBIT',
  'CREDIT',
  'TRANSFER',
  'OTHER',
]);

export const paymentStatusEnum = pgEnum('payment_status', ['PAID', 'PENDING', 'PARTIAL']);

export const documentTypeEnum = pgEnum('document_type', ['DNI', 'PASSPORT', 'OTHER']);
