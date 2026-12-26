export const USER_ROLES = ['OWNER', 'MANAGER', 'EMPLOYEE'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const USER_STATUSES = ['INVITED', 'ACTIVE', 'DISABLED'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const CLIENT_TYPES = ['WEB', 'DESKTOP'] as const;
export type ClientType = (typeof CLIENT_TYPES)[number];

export const AUTH_TOKEN_PURPOSES = ['INVITATION', 'PASSWORD_RESET'] as const;
export type AuthTokenPurpose = (typeof AUTH_TOKEN_PURPOSES)[number];

export const SHIFT_STATUSES = [
  'SCHEDULED',
  'CONFIRMED',
  'COVERED',
  'SWAP_PENDING',
  'ABSENT',
] as const;
export type ShiftStatus = (typeof SHIFT_STATUSES)[number];

export const SHIFT_CHANGE_TYPES = [
  'CREATED',
  'UPDATED',
  'REASSIGNED',
  'STATUS_CHANGED',
  'DELETED',
] as const;
export type ShiftChangeType = (typeof SHIFT_CHANGE_TYPES)[number];

export const REQUEST_TYPES = [
  'SHIFT_SWAP',
  'SHIFT_COVER',
  'LEAVE',
  'BIRTHDAY',
  'AVAILABILITY',
  'UNAVAILABILITY',
  'PERSONAL_EVENT',
] as const;
export type RequestType = (typeof REQUEST_TYPES)[number];

export const REQUEST_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const ROOM_TYPES = ['SINGLE', 'DOUBLE', 'TWIN', 'TRIPLE', 'SUITE', 'FAMILY'] as const;
export type RoomType = (typeof ROOM_TYPES)[number];

export const ROOM_STATUSES = ['AVAILABLE', 'OCCUPIED', 'MAINTENANCE', 'RESERVED'] as const;
export type RoomStatus = (typeof ROOM_STATUSES)[number];

export const RESERVATION_STATUSES = [
  'RESERVED',
  'CHECKED_IN',
  'CHECKED_OUT',
  'CANCELLED',
  'NO_SHOW',
] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export const PAYMENT_METHODS = ['CASH', 'DEBIT', 'CREDIT', 'TRANSFER', 'OTHER'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = ['PAID', 'PENDING', 'PARTIAL'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const DOCUMENT_TYPES = ['DNI', 'PASSPORT', 'OTHER'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const NOTIFICATION_TYPES = [
  'REQUEST_CREATED',
  'REQUEST_STATUS_CHANGED',
  'REPORT_FOLLOW_UP',
  'SHIFT_ASSIGNED',
  'SHIFT_CHANGED',
  'ROSTER_CONFLICT',
  'CASH_VARIANCE',
  'HOUSEKEEPING_CHECKOUT_DIRTY',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const CASH_SESSION_STATUSES = ['OPEN', 'CLOSED'] as const;
export type CashSessionStatus = (typeof CASH_SESSION_STATUSES)[number];

export const CASH_MOVEMENT_TYPES = ['PETTY_INCOME', 'PETTY_EXPENSE', 'CASH_DROP'] as const;
export type CashMovementType = (typeof CASH_MOVEMENT_TYPES)[number];

export const HOUSEKEEPING_STATUSES = [
  'DIRTY',
  'CLEANING',
  'CLEAN',
  'INSPECTED',
  'OUT_OF_ORDER',
] as const;
export type HousekeepingStatus = (typeof HOUSEKEEPING_STATUSES)[number];

export const HOUSEKEEPING_PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export type HousekeepingPriority = (typeof HOUSEKEEPING_PRIORITIES)[number];

export const HOUSEKEEPING_TASK_STATUSES = [
  'PENDING',
  'IN_PROGRESS',
  'COMPLETED',
  'INSPECTED',
] as const;
export type HousekeepingTaskStatus = (typeof HOUSEKEEPING_TASK_STATUSES)[number];

export const EMAIL_DELIVERY_STATUSES = ['SENT', 'FAILED', 'SKIPPED_UNCONFIGURED'] as const;
export type EmailDeliveryStatus = (typeof EMAIL_DELIVERY_STATUSES)[number];

export const DATE_FORMATS = ['dd/MM/yyyy', 'MM/dd/yyyy', 'yyyy-MM-dd'] as const;
export type DateFormatOption = (typeof DATE_FORMATS)[number];
