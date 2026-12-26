import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  check,
  date,
  index,
  inet,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import {
  authTokenPurposeEnum,
  cashMovementTypeEnum,
  cashSessionStatusEnum,
  clientTypeEnum,
  documentTypeEnum,
  emailDeliveryStatusEnum,
  housekeepingPriorityEnum,
  housekeepingStatusEnum,
  housekeepingTaskStatusEnum,
  notificationTypeEnum,
  paymentMethodEnum,
  paymentStatusEnum,
  requestStatusEnum,
  requestTypeEnum,
  reservationStatusEnum,
  roomStatusEnum,
  roomTypeEnum,
  shiftChangeTypeEnum,
  shiftStatusEnum,
  userRoleEnum,
  userStatusEnum,
} from './enums';

export const hotelSettings = pgTable(
  'hotel_settings',
  {
    id: uuid('id').primaryKey(),
    singletonKey: boolean('singleton_key').notNull().default(true),
    name: varchar('name', { length: 120 }).notNull(),
    address: text('address').notNull(),
    maxGuestCapacity: integer('max_guest_capacity').notNull(),
    totalRooms: integer('total_rooms').notNull(),
    timezone: varchar('timezone', { length: 64 })
      .notNull()
      .default('America/Argentina/Buenos_Aires'),
    dateFormat: varchar('date_format', { length: 20 }).notNull().default('dd/MM/yyyy'),
    currencyCode: char('currency_code', { length: 3 }).notNull().default('ARS'),
    allowEmployeeAreaRosterView: boolean('allow_employee_area_roster_view')
      .notNull()
      .default(false),
    maxWeeklyHours: smallint('max_weekly_hours').notNull().default(48),
    minRestHoursBetweenShifts: smallint('min_rest_hours_between_shifts').notNull().default(12),
    maxConsecutiveWorkDays: smallint('max_consecutive_work_days').notNull().default(6),
    guestDataRetentionDays: integer('guest_data_retention_days').notNull().default(1825),
    featureFlags: jsonb('feature_flags').$type<Record<string, boolean>>().notNull().default({}),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('hotel_settings_singleton_key_uidx').on(table.singletonKey),
    check('hotel_settings_singleton_check', sql`${table.singletonKey} = true`),
    check('hotel_settings_max_guest_capacity_check', sql`${table.maxGuestCapacity} > 0`),
    check('hotel_settings_total_rooms_check', sql`${table.totalRooms} > 0`),
  ],
);

export const workAreas = pgTable(
  'work_areas',
  {
    id: uuid('id').primaryKey(),
    code: varchar('code', { length: 32 }).notNull(),
    name: varchar('name', { length: 80 }).notNull(),
    colorHex: char('color_hex', { length: 7 }).notNull().default('#1E3A5F'),
    isFrontDesk: boolean('is_front_desk').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    displayOrder: smallint('display_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('work_areas_code_uidx').on(table.code),
    index('work_areas_active_order_idx').on(table.isActive, table.displayOrder),
  ],
);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey(),
    email: varchar('email', { length: 255 }).notNull(),
    passwordHash: text('password_hash'),
    fullName: varchar('full_name', { length: 120 }).notNull(),
    phone: varchar('phone', { length: 32 }),
    role: userRoleEnum('role').notNull(),
    primaryAreaId: uuid('primary_area_id').references(() => workAreas.id, {
      onDelete: 'set null',
    }),
    status: userStatusEnum('status').notNull().default('INVITED'),
    failedLoginAttempts: smallint('failed_login_attempts').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    passwordChangedAt: timestamp('password_changed_at', { withTimezone: true }),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('users_email_active_uidx')
      .on(sql`lower(${table.email})`)
      .where(sql`${table.deletedAt} IS NULL`),
    index('users_role_status_idx')
      .on(table.role, table.status)
      .where(sql`${table.deletedAt} IS NULL`),
    index('users_primary_area_idx').on(table.primaryAreaId),
    check(
      'users_active_requires_password_check',
      sql`${table.status} <> 'ACTIVE' OR ${table.passwordHash} IS NOT NULL`,
    ),
  ],
);

export const userAreaAssignments = pgTable(
  'user_area_assignments',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    areaId: uuid('area_id')
      .notNull()
      .references(() => workAreas.id, { onDelete: 'cascade' }),
    isAreaManager: boolean('is_area_manager').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.areaId] }),
    index('user_area_assignments_area_mgr_idx').on(table.areaId, table.isAreaManager),
  ],
);

export const authTokens = pgTable(
  'auth_tokens',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    purpose: authTokenPurposeEnum('purpose').notNull(),
    tokenHash: char('token_hash', { length: 64 }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdIp: inet('created_ip'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('auth_tokens_hash_uidx').on(table.tokenHash),
    index('auth_tokens_user_purpose_unused_idx')
      .on(table.userId, table.purpose)
      .where(sql`${table.usedAt} IS NULL`),
    index('auth_tokens_expires_at_idx').on(table.expiresAt),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenFamilyId: uuid('token_family_id').notNull(),
    tokenHash: char('token_hash', { length: 64 }).notNull(),
    refreshTokenHash: char('refresh_token_hash', { length: 64 }),
    clientType: clientTypeEnum('client_type').notNull(),
    deviceName: varchar('device_name', { length: 120 }),
    userAgent: text('user_agent'),
    ipAddress: inet('ip_address'),
    elevatedAt: timestamp('elevated_at', { withTimezone: true }),
    lastActivityAt: timestamp('last_activity_at', { withTimezone: true }).notNull().defaultNow(),
    idleExpiresAt: timestamp('idle_expires_at', { withTimezone: true }).notNull(),
    absoluteExpiresAt: timestamp('absolute_expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokeReason: varchar('revoke_reason', { length: 64 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('sessions_token_hash_uidx').on(table.tokenHash),
    uniqueIndex('sessions_refresh_token_hash_uidx')
      .on(table.refreshTokenHash)
      .where(sql`${table.refreshTokenHash} IS NOT NULL`),
    index('sessions_user_active_idx')
      .on(table.userId)
      .where(sql`${table.revokedAt} IS NULL`),
    index('sessions_family_idx').on(table.tokenFamilyId),
    index('sessions_absolute_expires_idx').on(table.absoluteExpiresAt),
  ],
);

export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey(),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    actorRole: userRoleEnum('actor_role'),
    action: varchar('action', { length: 64 }).notNull(),
    entityType: varchar('entity_type', { length: 48 }).notNull(),
    entityId: uuid('entity_id'),
    requestId: uuid('request_id').notNull(),
    ipAddress: inet('ip_address'),
    userAgent: text('user_agent'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('audit_log_created_at_idx').on(table.createdAt),
    index('audit_log_entity_idx').on(table.entityType, table.entityId),
    index('audit_log_actor_idx').on(table.actorId, table.createdAt),
    index('audit_log_action_idx').on(table.action, table.createdAt),
  ],
);

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    actorId: uuid('actor_id').notNull(),
    key: varchar('key', { length: 128 }).notNull(),
    endpoint: varchar('endpoint', { length: 128 }).notNull(),
    requestHash: char('request_hash', { length: 64 }).notNull(),
    responseStatus: smallint('response_status').notNull(),
    responseBody: jsonb('response_body').$type<Record<string, unknown>>().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.actorId, table.key] }),
    index('idempotency_keys_expires_at_idx').on(table.expiresAt),
  ],
);

export const rateLimitBuckets = pgTable(
  'rate_limit_buckets',
  {
    bucketKey: varchar('bucket_key', { length: 255 }).primaryKey(),
    hits: integer('hits').notNull().default(0),
    resetAt: timestamp('reset_at', { withTimezone: true }).notNull(),
  },
  (table) => [index('rate_limit_buckets_reset_at_idx').on(table.resetAt)],
);

export interface ShiftSnapshotJson {
  workDate: string;
  startsAt: string;
  endsAt: string;
  areaId: string;
  areaName: string;
  employeeId: string;
  employeeName: string;
  status: 'SCHEDULED' | 'CONFIRMED' | 'COVERED' | 'SWAP_PENDING' | 'ABSENT';
  notes: string | null;
}

export const shifts = pgTable(
  'shifts',
  {
    id: uuid('id').primaryKey(),
    workDate: date('work_date', { mode: 'string' }).notNull(),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    areaId: uuid('area_id')
      .notNull()
      .references(() => workAreas.id, { onDelete: 'restrict' }),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    status: shiftStatusEnum('status').notNull().default('SCHEDULED'),
    notes: text('notes'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('shifts_work_date_area_idx')
      .on(table.workDate, table.areaId)
      .where(sql`${table.deletedAt} IS NULL`),
    index('shifts_employee_interval_idx')
      .on(table.employeeId, table.startsAt, table.endsAt)
      .where(sql`${table.deletedAt} IS NULL`),
    index('shifts_interval_idx')
      .on(table.startsAt, table.endsAt)
      .where(sql`${table.deletedAt} IS NULL`),
    index('shifts_status_idx')
      .on(table.status)
      .where(sql`${table.deletedAt} IS NULL`),
    check('shifts_end_after_start_check', sql`${table.endsAt} > ${table.startsAt}`),
    check(
      'shifts_max_duration_24h_check',
      sql`${table.endsAt} <= ${table.startsAt} + interval '24 hours'`,
    ),
  ],
);

export const shiftHistory = pgTable(
  'shift_history',
  {
    id: uuid('id').primaryKey(),
    shiftId: uuid('shift_id')
      .notNull()
      .references(() => shifts.id, { onDelete: 'restrict' }),
    shiftVersion: integer('shift_version').notNull(),
    changeType: shiftChangeTypeEnum('change_type').notNull(),
    snapshot: jsonb('snapshot').$type<ShiftSnapshotJson>().notNull(),
    changedBy: uuid('changed_by').references(() => users.id, { onDelete: 'set null' }),
    reason: text('reason'),
    changedAt: timestamp('changed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('shift_history_shift_version_idx').on(table.shiftId, table.shiftVersion),
    index('shift_history_changed_at_idx').on(table.changedAt),
  ],
);

export const shiftRequests = pgTable(
  'shift_requests',
  {
    id: uuid('id').primaryKey(),
    requesterId: uuid('requester_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    areaId: uuid('area_id').references(() => workAreas.id, { onDelete: 'set null' }),
    type: requestTypeEnum('type').notNull(),
    shiftId: uuid('shift_id').references(() => shifts.id, { onDelete: 'restrict' }),
    targetEmployeeId: uuid('target_employee_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    targetShiftId: uuid('target_shift_id').references(() => shifts.id, { onDelete: 'restrict' }),
    startDate: date('start_date', { mode: 'string' }),
    endDate: date('end_date', { mode: 'string' }),
    reason: text('reason').notNull(),
    status: requestStatusEnum('status').notNull().default('PENDING'),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewComment: text('review_comment'),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('shift_requests_status_created_idx').on(table.status, table.createdAt),
    index('shift_requests_requester_status_idx').on(table.requesterId, table.status),
    index('shift_requests_area_status_idx').on(table.areaId, table.status),
    index('shift_requests_shift_idx')
      .on(table.shiftId)
      .where(sql`${table.shiftId} IS NOT NULL`),
    index('shift_requests_approved_unavail_idx')
      .on(table.requesterId, table.type, table.startDate, table.endDate)
      .where(sql`${table.status} = 'APPROVED'`),
    check(
      'shift_requests_reject_comment_check',
      sql`${table.status} <> 'REJECTED' OR length(trim(coalesce(${table.reviewComment}, ''))) >= 5`,
    ),
    check(
      'shift_requests_date_range_check',
      sql`${table.endDate} IS NULL OR ${table.startDate} IS NULL OR ${table.endDate} >= ${table.startDate}`,
    ),
  ],
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey(),
    recipientId: uuid('recipient_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: notificationTypeEnum('type').notNull(),
    title: varchar('title', { length: 160 }).notNull(),
    body: text('body').notNull(),
    entityType: varchar('entity_type', { length: 48 }).notNull(),
    entityId: uuid('entity_id'),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('notifications_recipient_created_idx').on(table.recipientId, table.createdAt),
    index('notifications_recipient_unread_idx')
      .on(table.recipientId)
      .where(sql`${table.readAt} IS NULL`),
  ],
);

export interface ChecklistSnapshotItemJson {
  itemId: string;
  label: string;
  isRequired: boolean;
  checked: boolean;
  note: string | null;
}

export const checklistTemplates = pgTable(
  'checklist_templates',
  {
    id: uuid('id').primaryKey(),
    areaId: uuid('area_id')
      .notNull()
      .references(() => workAreas.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 120 }).notNull(),
    description: text('description'),
    isActive: boolean('is_active').notNull().default(true),
    version: integer('version').notNull().default(1),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('checklist_templates_active_area_uidx')
      .on(table.areaId)
      .where(sql`${table.isActive} = true AND ${table.deletedAt} IS NULL`),
    index('checklist_templates_area_idx').on(table.areaId, table.isActive),
  ],
);

export const checklistTemplateItems = pgTable(
  'checklist_template_items',
  {
    id: uuid('id').primaryKey(),
    templateId: uuid('template_id')
      .notNull()
      .references(() => checklistTemplates.id, { onDelete: 'cascade' }),
    label: varchar('label', { length: 200 }).notNull(),
    isRequired: boolean('is_required').notNull().default(true),
    sortOrder: smallint('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('checklist_template_items_tpl_order_idx').on(table.templateId, table.sortOrder),
    check('checklist_template_items_sort_check', sql`${table.sortOrder} >= 0`),
  ],
);

export const shiftReports = pgTable(
  'shift_reports',
  {
    id: uuid('id').primaryKey(),
    shiftId: uuid('shift_id')
      .notNull()
      .references(() => shifts.id, { onDelete: 'restrict' }),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    areaId: uuid('area_id')
      .notNull()
      .references(() => workAreas.id, { onDelete: 'restrict' }),
    templateId: uuid('template_id').references(() => checklistTemplates.id, {
      onDelete: 'set null',
    }),
    checklistSnapshot: jsonb('checklist_snapshot')
      .$type<ChecklistSnapshotItemJson[]>()
      .notNull()
      .default([]),
    summary: text('summary').notNull(),
    observations: text('observations'),
    requiresFollowUp: boolean('requires_follow_up').notNull().default(false),
    followUpResolvedAt: timestamp('follow_up_resolved_at', { withTimezone: true }),
    followUpResolvedBy: uuid('follow_up_resolved_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    followUpResolutionNote: text('follow_up_resolution_note'),
    isAmended: boolean('is_amended').notNull().default(false),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('shift_reports_shift_uidx').on(table.shiftId),
    index('shift_reports_submitted_at_idx').on(table.submittedAt),
    index('shift_reports_area_submitted_idx').on(table.areaId, table.submittedAt),
    index('shift_reports_employee_submitted_idx').on(table.employeeId, table.submittedAt),
    index('shift_reports_open_follow_up_idx')
      .on(table.requiresFollowUp)
      .where(sql`${table.requiresFollowUp} = true AND ${table.followUpResolvedAt} IS NULL`),
  ],
);

export const shiftReportAmendments = pgTable(
  'shift_report_amendments',
  {
    id: uuid('id').primaryKey(),
    reportId: uuid('report_id')
      .notNull()
      .references(() => shiftReports.id, { onDelete: 'restrict' }),
    amendedBy: uuid('amended_by').references(() => users.id, { onDelete: 'set null' }),
    reason: text('reason').notNull(),
    changes: jsonb('changes').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('shift_report_amendments_report_idx').on(table.reportId, table.createdAt),
    check('shift_report_amendments_reason_check', sql`length(trim(${table.reason})) >= 10`),
  ],
);

export const shiftReportAttachments = pgTable(
  'shift_report_attachments',
  {
    id: uuid('id').primaryKey(),
    reportId: uuid('report_id')
      .notNull()
      .references(() => shiftReports.id, { onDelete: 'restrict' }),
    storageKey: varchar('storage_key', { length: 512 }).notNull(),
    originalFilename: varchar('original_filename', { length: 255 }).notNull(),
    mimeType: varchar('mime_type', { length: 64 }).notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    sha256Hash: char('sha256_hash', { length: 64 }).notNull(),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('shift_report_attachments_storage_key_uidx').on(table.storageKey),
    index('shift_report_attachments_report_idx').on(table.reportId),
    check(
      'shift_report_attachments_size_check',
      sql`${table.sizeBytes} > 0 AND ${table.sizeBytes} <= 4194304`,
    ),
    check(
      'shift_report_attachments_mime_check',
      sql`${table.mimeType} IN ('image/jpeg', 'image/png', 'image/webp')`,
    ),
  ],
);

export const rooms = pgTable(
  'rooms',
  {
    id: uuid('id').primaryKey(),
    roomNumber: varchar('room_number', { length: 16 }).notNull(),
    floorOrWing: varchar('floor_or_wing', { length: 32 }).notNull(),
    roomType: roomTypeEnum('room_type').notNull(),
    maxCapacity: smallint('max_capacity').notNull(),
    status: roomStatusEnum('status').notNull().default('AVAILABLE'),
    housekeepingStatus: housekeepingStatusEnum('housekeeping_status').notNull().default('CLEAN'),
    notes: text('notes'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('rooms_room_number_active_uidx')
      .on(table.roomNumber)
      .where(sql`${table.deletedAt} IS NULL`),
    index('rooms_status_active_idx')
      .on(table.status)
      .where(sql`${table.deletedAt} IS NULL`),
    index('rooms_floor_or_wing_idx').on(table.floorOrWing),
    index('rooms_housekeeping_status_idx')
      .on(table.housekeepingStatus)
      .where(sql`${table.deletedAt} IS NULL`),
    check('rooms_max_capacity_check', sql`${table.maxCapacity} BETWEEN 1 AND 12`),
  ],
);

export const guests = pgTable(
  'guests',
  {
    id: uuid('id').primaryKey(),
    fullName: varchar('full_name', { length: 160 }).notNull(),
    documentType: documentTypeEnum('document_type').notNull(),
    documentNumber: varchar('document_number', { length: 64 }).notNull(),
    documentHash: char('document_hash', { length: 64 }).notNull(),
    nationality: char('nationality', { length: 2 }).notNull(),
    email: varchar('email', { length: 255 }),
    phone: varchar('phone', { length: 32 }),
    notes: text('notes'),
    anonymizedAt: timestamp('anonymized_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('guests_document_hash_idx').on(table.documentHash),
    index('guests_nationality_active_idx')
      .on(table.nationality)
      .where(sql`${table.deletedAt} IS NULL`),
    index('guests_lower_full_name_idx').on(sql`lower(${table.fullName})`),
    check('guests_nationality_iso_check', sql`${table.nationality} ~ '^[A-Z]{2}$'`),
  ],
);

export const reservations = pgTable(
  'reservations',
  {
    id: uuid('id').primaryKey(),
    confirmationCode: varchar('confirmation_code', { length: 16 }).notNull(),
    guestId: uuid('guest_id')
      .notNull()
      .references(() => guests.id, { onDelete: 'restrict' }),
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'restrict' }),
    checkInDate: date('check_in_date', { mode: 'string' }).notNull(),
    checkOutDate: date('check_out_date', { mode: 'string' }).notNull(),
    actualCheckInAt: timestamp('actual_check_in_at', { withTimezone: true }),
    actualCheckOutAt: timestamp('actual_check_out_at', { withTimezone: true }),
    guestsCount: smallint('guests_count').notNull(),
    companionsCount: smallint('companions_count').notNull(),
    status: reservationStatusEnum('status').notNull().default('RESERVED'),
    paymentMethod: paymentMethodEnum('payment_method').notNull(),
    paymentMethodDetail: varchar('payment_method_detail', { length: 120 }),
    paymentStatus: paymentStatusEnum('payment_status').notNull().default('PENDING'),
    totalAmountCents: bigint('total_amount_cents', { mode: 'number' }).notNull().default(0),
    paidAmountCents: bigint('paid_amount_cents', { mode: 'number' }).notNull().default(0),
    currencyCode: char('currency_code', { length: 3 }).notNull().default('ARS'),
    paymentReference: varchar('payment_reference', { length: 64 }),
    notes: text('notes'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('reservations_confirmation_code_uidx').on(table.confirmationCode),
    index('reservations_status_dates_idx').on(table.status, table.checkInDate, table.checkOutDate),
    index('reservations_room_status_idx').on(table.roomId, table.status),
    index('reservations_guest_idx').on(table.guestId),
    index('reservations_payment_status_idx').on(table.paymentStatus),
    check('reservations_dates_check', sql`${table.checkOutDate} > ${table.checkInDate}`),
    check(
      'reservations_guests_count_check',
      sql`${table.guestsCount} >= 1 AND ${table.companionsCount} = ${table.guestsCount} - 1`,
    ),
    check(
      'reservations_amounts_check',
      sql`${table.paidAmountCents} >= 0 AND ${table.totalAmountCents} >= 0`,
    ),
  ],
);

export const reservationPayments = pgTable(
  'reservation_payments',
  {
    id: uuid('id').primaryKey(),
    reservationId: uuid('reservation_id')
      .notNull()
      .references(() => reservations.id, { onDelete: 'restrict' }),
    amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
    currencyCode: char('currency_code', { length: 3 }).notNull().default('ARS'),
    paymentMethod: paymentMethodEnum('payment_method').notNull(),
    paymentMethodDetail: varchar('payment_method_detail', { length: 120 }),
    reference: varchar('reference', { length: 64 }),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    recordedBy: uuid('recorded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('reservation_payments_received_method_idx').on(table.receivedAt, table.paymentMethod),
    index('reservation_payments_reservation_idx').on(table.reservationId),
    check('reservation_payments_amount_positive_check', sql`${table.amountCents} > 0`),
  ],
);

export const cashSessions = pgTable(
  'cash_sessions',
  {
    id: uuid('id').primaryKey(),
    status: cashSessionStatusEnum('status').notNull().default('OPEN'),
    currencyCode: char('currency_code', { length: 3 }).notNull().default('ARS'),
    openedBy: uuid('opened_by').references(() => users.id, { onDelete: 'set null' }),
    openedAt: timestamp('opened_at', { withTimezone: true }).notNull().defaultNow(),
    openingBalanceCents: bigint('opening_balance_cents', { mode: 'number' }).notNull(),
    openingNotes: text('opening_notes'),
    closedBy: uuid('closed_by').references(() => users.id, { onDelete: 'set null' }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closingNotes: text('closing_notes'),
    expectedCashCents: bigint('expected_cash_cents', { mode: 'number' }),
    cashPaymentsCents: bigint('cash_payments_cents', { mode: 'number' }),
    debitPaymentsCents: bigint('debit_payments_cents', { mode: 'number' }),
    creditPaymentsCents: bigint('credit_payments_cents', { mode: 'number' }),
    transferPaymentsCents: bigint('transfer_payments_cents', { mode: 'number' }),
    otherPaymentsCents: bigint('other_payments_cents', { mode: 'number' }),
    pettyIncomeCents: bigint('petty_income_cents', { mode: 'number' }),
    pettyExpenseCents: bigint('petty_expense_cents', { mode: 'number' }),
    cashDropCents: bigint('cash_drop_cents', { mode: 'number' }),
    declaredCashCents: bigint('declared_cash_cents', { mode: 'number' }),
    varianceCashCents: bigint('variance_cash_cents', { mode: 'number' }),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('cash_sessions_single_open_uidx')
      .on(sql`(true)`)
      .where(sql`${table.status} = 'OPEN'`),
    index('cash_sessions_opened_at_idx').on(table.openedAt),
    index('cash_sessions_status_idx').on(table.status),
    check('cash_sessions_opening_non_negative_check', sql`${table.openingBalanceCents} >= 0`),
    check(
      'cash_sessions_declared_non_negative_check',
      sql`${table.declaredCashCents} IS NULL OR ${table.declaredCashCents} >= 0`,
    ),
    check(
      'cash_sessions_variance_notes_check',
      sql`${table.status} = 'OPEN' OR COALESCE(${table.varianceCashCents}, 0) = 0 OR length(trim(COALESCE(${table.closingNotes}, ''))) >= 5`,
    ),
  ],
);

export const cashMovements = pgTable(
  'cash_movements',
  {
    id: uuid('id').primaryKey(),
    cashSessionId: uuid('cash_session_id')
      .notNull()
      .references(() => cashSessions.id, { onDelete: 'restrict' }),
    type: cashMovementTypeEnum('type').notNull(),
    amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
    currencyCode: char('currency_code', { length: 3 }).notNull().default('ARS'),
    description: varchar('description', { length: 240 }).notNull(),
    reference: varchar('reference', { length: 64 }),
    recordedBy: uuid('recorded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('cash_movements_session_idx').on(table.cashSessionId, table.createdAt),
    check('cash_movements_amount_positive_check', sql`${table.amountCents} > 0`),
  ],
);

export const housekeepingTasks = pgTable(
  'housekeeping_tasks',
  {
    id: uuid('id').primaryKey(),
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'restrict' }),
    taskDate: date('task_date', { mode: 'string' }).notNull(),
    priority: housekeepingPriorityEnum('priority').notNull().default('NORMAL'),
    status: housekeepingTaskStatusEnum('status').notNull().default('PENDING'),
    assignedTo: uuid('assigned_to').references(() => users.id, { onDelete: 'set null' }),
    inspectedBy: uuid('inspected_by').references(() => users.id, { onDelete: 'set null' }),
    notes: text('notes'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    inspectedAt: timestamp('inspected_at', { withTimezone: true }),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('housekeeping_tasks_room_date_active_uidx')
      .on(table.roomId, table.taskDate)
      .where(sql`${table.status} IN ('PENDING', 'IN_PROGRESS')`),
    index('housekeeping_tasks_date_status_idx').on(table.taskDate, table.status),
    index('housekeeping_tasks_assigned_idx').on(table.assignedTo, table.taskDate),
  ],
);

export const emailDeliveries = pgTable(
  'email_deliveries',
  {
    id: uuid('id').primaryKey(),
    recipientEmail: varchar('recipient_email', { length: 255 }).notNull(),
    template: varchar('template', { length: 64 }).notNull(),
    subject: varchar('subject', { length: 200 }).notNull(),
    status: emailDeliveryStatusEnum('status').notNull(),
    provider: varchar('provider', { length: 40 }).notNull(),
    providerMessageId: varchar('provider_message_id', { length: 120 }),
    errorMessage: text('error_message'),
    entityType: varchar('entity_type', { length: 64 }),
    entityId: uuid('entity_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('email_deliveries_created_at_idx').on(table.createdAt),
    index('email_deliveries_status_idx').on(table.status),
  ],
);
