import { z } from 'zod';
import type { ShiftStatus } from '../enums';
import type { ReservationDto, RoomDto } from './guests';

export function validateDesktopApiUrl(
  rawUrl: string,
  allowLocalHttp: boolean,
): { valid: boolean; normalizedUrl?: string; reason?: string } {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return { valid: false, reason: 'Ingresá la URL del servidor GHR.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'La URL del servidor no tiene un formato válido.' };
  }

  if (parsed.protocol === 'postgres:' || parsed.protocol === 'postgresql:') {
    return {
      valid: false,
      reason:
        'Nunca se debe conectar el cliente de escritorio directo a PostgreSQL/Neon. Usá la URL HTTPS de la API.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      reason: 'La URL del servidor no puede contener usuario ni contraseña.',
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (hostname.endsWith('.neon.tech') || hostname.includes('neon.tech')) {
    return {
      valid: false,
      reason: 'El ejecutable solo se comunica con la API HTTPS, nunca directo con Neon.',
    };
  }

  const isLocalHost = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';

  if (parsed.protocol === 'https:') {
    return { valid: true, normalizedUrl: parsed.origin };
  }

  if (parsed.protocol === 'http:' && allowLocalHttp && isLocalHost) {
    return { valid: true, normalizedUrl: parsed.origin };
  }

  return {
    valid: false,
    reason: allowLocalHttp
      ? 'Usá HTTPS en producción o http://localhost solo para desarrollo local.'
      : 'La conexión requiere HTTPS obligatorio.',
  };
}

export const desktopServerConfigSchema = z.object({
  apiBaseUrl: z.string().trim().min(1).max(255),
  deviceName: z
    .string()
    .trim()
    .min(2, 'Ingresá un nombre para identificar este puesto (mín. 2 caracteres).')
    .max(120),
  autoLockMinutes: z.number().int().min(5).max(60).default(15),
});

export type DesktopServerConfigInput = z.infer<typeof desktopServerConfigSchema>;

export interface ReceptionTodayShiftDto {
  id: string;
  workDate: string;
  localStartTime: string;
  localEndTime: string;
  crossesMidnight: boolean;
  isCarryover: boolean;
  isActiveNow: boolean;
  areaId: string;
  areaName: string;
  areaColorHex: string;
  employeeId: string;
  employeeName: string;
  status: ShiftStatus;
}

export interface ReceptionTodayFollowUpDto {
  id: string;
  workDate: string;
  areaName: string;
  employeeName: string;
  summary: string;
  submittedAt: string;
}

export interface ReceptionTodayDto {
  date: string;
  timezone: string;
  hotelName: string;
  currencyCode: string;
  generatedAt: string;
  staffOnDutyNow: ReceptionTodayShiftDto[];
  todayShifts: ReceptionTodayShiftDto[];
  nextHandoverShift: ReceptionTodayShiftDto | null;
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
    checkInsCompleted: number;
    checkOutsCompleted: number;
  };
  todayMovements: ReservationDto[];
  openFollowUps: ReceptionTodayFollowUpDto[];
  rooms: RoomDto[];
}
