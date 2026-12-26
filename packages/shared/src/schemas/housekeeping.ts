import { z } from 'zod';
import {
  HOUSEKEEPING_PRIORITIES,
  HOUSEKEEPING_STATUSES,
  HOUSEKEEPING_TASK_STATUSES,
  type HousekeepingPriority,
  type HousekeepingStatus,
  type HousekeepingTaskStatus,
} from '../enums';
import { expectedVersionSchema, uuidSchema } from './common';
import type { RoomDto } from './guests';

const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener formato YYYY-MM-DD.');

export const updateRoomHousekeepingSchema = z.object({
  housekeepingStatus: z.enum(HOUSEKEEPING_STATUSES),
  notes: z.string().trim().max(500).nullable().optional(),
  expectedVersion: expectedVersionSchema,
});

export type UpdateRoomHousekeepingInput = z.infer<typeof updateRoomHousekeepingSchema>;

export const createHousekeepingTaskSchema = z.object({
  roomId: uuidSchema,
  taskDate: dateOnlySchema,
  priority: z.enum(HOUSEKEEPING_PRIORITIES).default('NORMAL'),
  assignedTo: uuidSchema.nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

export type CreateHousekeepingTaskInput = z.infer<typeof createHousekeepingTaskSchema>;

export const updateHousekeepingTaskSchema = z.object({
  status: z.enum(HOUSEKEEPING_TASK_STATUSES).optional(),
  priority: z.enum(HOUSEKEEPING_PRIORITIES).optional(),
  assignedTo: uuidSchema.nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  expectedVersion: expectedVersionSchema,
});

export type UpdateHousekeepingTaskInput = z.infer<typeof updateHousekeepingTaskSchema>;

export const listHousekeepingQuerySchema = z.object({
  date: dateOnlySchema.optional(),
  status: z.enum(HOUSEKEEPING_STATUSES).optional(),
});

export type ListHousekeepingQuery = z.infer<typeof listHousekeepingQuerySchema>;

export interface HousekeepingTaskDto {
  id: string;
  roomId: string;
  roomNumber: string;
  floorOrWing: string;
  roomStatus: RoomDto['status'];
  roomHousekeepingStatus: HousekeepingStatus;
  taskDate: string;
  priority: HousekeepingPriority;
  status: HousekeepingTaskStatus;
  assignedTo: string | null;
  assignedToName: string | null;
  inspectedBy: string | null;
  inspectedByName: string | null;
  notes: string | null;
  startedAt: string | null;
  completedAt: string | null;
  inspectedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface HousekeepingStaffOptionDto {
  id: string;
  fullName: string;
  role: string;
}

export interface HousekeepingBoardDto {
  date: string;
  counts: Record<HousekeepingStatus, number> & { total: number };
  rooms: RoomDto[];
  tasks: HousekeepingTaskDto[];
  staffOptions: HousekeepingStaffOptionDto[];
}
