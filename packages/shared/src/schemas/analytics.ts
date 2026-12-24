import { z } from 'zod';
import type {
  DocumentType,
  PaymentMethod,
  PaymentStatus,
  RequestStatus,
  RequestType,
  ReservationStatus,
  ShiftStatus,
  UserRole,
} from '../enums';
import type { RosterConflict } from '../domain/roster';
import { paginationQuerySchema, uuidSchema } from './common';

const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener formato YYYY-MM-DD.');

export const listAuditLogsQuerySchema = paginationQuerySchema.extend({
  actorId: uuidSchema.optional(),
  action: z.string().trim().min(1).max(64).optional(),
  entityType: z.string().trim().min(1).max(48).optional(),
  requestId: uuidSchema.optional(),
  from: dateOnlySchema.optional(),
  to: dateOnlySchema.optional(),
  search: z.string().trim().max(120).optional(),
});

export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuerySchema>;

export const exportAuditLogsQuerySchema = z.object({
  actorId: uuidSchema.optional(),
  action: z.string().trim().min(1).max(64).optional(),
  entityType: z.string().trim().min(1).max(48).optional(),
  requestId: uuidSchema.optional(),
  from: dateOnlySchema.optional(),
  to: dateOnlySchema.optional(),
  search: z.string().trim().max(120).optional(),
});

export type ExportAuditLogsQuery = z.infer<typeof exportAuditLogsQuerySchema>;

export interface AuditLogEntryDto {
  id: string;
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  actorRole: UserRole | null;
  action: string;
  entityType: string;
  entityId: string | null;
  requestId: string;
  ipAddress: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface AuditFilterOptionsDto {
  actions: string[];
  entityTypes: string[];
  actors: { id: string; fullName: string; email: string }[];
}

export const operationalFormatSchema = z.enum(['json', 'csv', 'pdf']).default('json');
export type OperationalExportFormat = z.infer<typeof operationalFormatSchema>;

export const dailyGuestsReportQuerySchema = z.object({
  date: dateOnlySchema.optional(),
  format: operationalFormatSchema,
});

export type DailyGuestsReportQuery = z.infer<typeof dailyGuestsReportQuerySchema>;

export const occupancyReportQuerySchema = z.object({
  from: dateOnlySchema,
  to: dateOnlySchema,
  format: operationalFormatSchema,
});

export type OccupancyReportQuery = z.infer<typeof occupancyReportQuerySchema>;

export const workedHoursReportQuerySchema = z.object({
  from: dateOnlySchema,
  to: dateOnlySchema,
  areaId: uuidSchema.optional(),
  employeeId: uuidSchema.optional(),
  format: operationalFormatSchema,
});

export type WorkedHoursReportQuery = z.infer<typeof workedHoursReportQuerySchema>;

export interface DailyGuestReportRowDto {
  confirmationCode: string;
  roomNumber: string;
  floorOrWing: string;
  guestFullName: string;
  documentType: DocumentType;
  documentNumber: string;
  nationality: string;
  guestsCount: number;
  companionsCount: number;
  checkInDate: string;
  checkOutDate: string;
  status: ReservationStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  totalAmountCents: number;
  paidAmountCents: number;
  currencyCode: string;
}

export interface DailyGuestsReportDto {
  date: string;
  timezone: string;
  currencyCode: string;
  maxGuestCapacity: number;
  totalGuestsCount: number;
  totalRoomsCount: number;
  rows: DailyGuestReportRowDto[];
}

export interface DailyOccupancyPointDto {
  date: string;
  occupiedRooms: number;
  totalCatalogRooms: number;
  guestsCount: number;
  maxGuestCapacity: number;
  occupancyPercent: number;
  activeReservations: number;
}

export interface OccupancyReportDto {
  from: string;
  to: string;
  timezone: string;
  summary: {
    daysCount: number;
    averageOccupancyPercent: number;
    peakOccupancyPercent: number;
    peakDate: string | null;
    totalRoomNights: number;
    totalGuestNights: number;
  };
  days: DailyOccupancyPointDto[];
}

export interface WorkedHoursRowDto {
  employeeId: string;
  employeeName: string;
  areaId: string;
  areaName: string;
  shiftCount: number;
  totalMinutes: number;
  dayMinutes: number;
  nightMinutes: number;
  totalHours: number;
  dayHours: number;
  nightHours: number;
}

export interface WorkedHoursReportDto {
  from: string;
  to: string;
  timezone: string;
  areaFilterName: string;
  rows: WorkedHoursRowDto[];
  totals: {
    totalShifts: number;
    totalMinutes: number;
    dayMinutes: number;
    nightMinutes: number;
    totalHours: number;
    dayHours: number;
    nightHours: number;
  };
}

export interface DashboardPendingRequestItem {
  id: string;
  type: RequestType;
  requesterName: string;
  areaName: string | null;
  status: RequestStatus;
  createdAt: string;
}

export interface DashboardFollowUpReportItem {
  id: string;
  employeeName: string;
  areaName: string;
  workDate: string;
  summary: string;
  submittedAt: string;
}

export interface DashboardConflictAlertItem {
  shiftId: string;
  workDate: string;
  employeeName: string;
  areaName: string;
  conflict: RosterConflict;
}

export interface OwnerDashboardDto {
  kind: 'OWNER';
  date: string;
  timezone: string;
  currencyCode: string;
  role: 'OWNER' | 'MANAGER';
  occupancy: {
    presentGuests: number;
    maxGuestCapacity: number;
    occupancyPercent: number;
    roomsOccupied: number;
    roomsAvailable: number;
    roomsMaintenance: number;
    roomsReserved: number;
    totalCatalogRooms: number;
    arrivalsPending: number;
    departuresPending: number;
    todayRevenueTotalCents: number | null;
  };
  operations: {
    pendingRequestsCount: number;
    openFollowUpReportsCount: number;
    rosterConflictsCount: number;
    activeAreasCount: number;
    activeStaffCount: number | null;
    unreadNotificationsCount: number;
  };
  pendingRequests: DashboardPendingRequestItem[];
  openFollowUpReports: DashboardFollowUpReportItem[];
  rosterConflictAlerts: DashboardConflictAlertItem[];
}

export interface EmployeeDashboardDto {
  kind: 'EMPLOYEE';
  date: string;
  timezone: string;
  nextShift: {
    id: string;
    workDate: string;
    localStartTime: string;
    localEndTime: string;
    crossesMidnight: boolean;
    areaName: string;
    status: ShiftStatus;
    startsAt: string;
    endsAt: string;
    isActiveNow: boolean;
    startsInMinutes: number;
  } | null;
  pendingRequestsCount: number;
  pendingRequests: {
    id: string;
    type: RequestType;
    status: RequestStatus;
    startDate: string | null;
    createdAt: string;
  }[];
  pendingReportsCount: number;
  pendingReports: {
    shiftId: string;
    workDate: string;
    localStartTime: string;
    localEndTime: string;
    areaName: string;
  }[];
  upcomingDates: {
    id: string;
    type: RequestType;
    startDate: string;
    endDate: string;
    reason: string;
  }[];
  unreadNotificationsCount: number;
}
