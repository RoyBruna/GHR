import { relations } from 'drizzle-orm';
import {
  auditLog,
  authTokens,
  checklistTemplateItems,
  checklistTemplates,
  guests,
  notifications,
  reservationPayments,
  reservations,
  rooms,
  sessions,
  shiftHistory,
  shiftReportAmendments,
  shiftReportAttachments,
  shiftReports,
  shiftRequests,
  shifts,
  userAreaAssignments,
  users,
  workAreas,
} from './tables';

export const workAreasRelations = relations(workAreas, ({ many }) => ({
  primaryUsers: many(users),
  assignments: many(userAreaAssignments),
  shifts: many(shifts),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  primaryArea: one(workAreas, {
    fields: [users.primaryAreaId],
    references: [workAreas.id],
  }),
  areaAssignments: many(userAreaAssignments),
  sessions: many(sessions),
  authTokens: many(authTokens),
  auditEntries: many(auditLog),
  shifts: many(shifts),
}));

export const userAreaAssignmentsRelations = relations(userAreaAssignments, ({ one }) => ({
  user: one(users, {
    fields: [userAreaAssignments.userId],
    references: [users.id],
  }),
  area: one(workAreas, {
    fields: [userAreaAssignments.areaId],
    references: [workAreas.id],
  }),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, {
    fields: [sessions.userId],
    references: [users.id],
  }),
}));

export const authTokensRelations = relations(authTokens, ({ one }) => ({
  user: one(users, {
    fields: [authTokens.userId],
    references: [users.id],
  }),
}));

export const shiftsRelations = relations(shifts, ({ one, many }) => ({
  area: one(workAreas, {
    fields: [shifts.areaId],
    references: [workAreas.id],
  }),
  employee: one(users, {
    fields: [shifts.employeeId],
    references: [users.id],
  }),
  history: many(shiftHistory),
}));

export const shiftHistoryRelations = relations(shiftHistory, ({ one }) => ({
  shift: one(shifts, {
    fields: [shiftHistory.shiftId],
    references: [shifts.id],
  }),
  actor: one(users, {
    fields: [shiftHistory.changedBy],
    references: [users.id],
  }),
}));

export const shiftRequestsRelations = relations(shiftRequests, ({ one }) => ({
  requester: one(users, {
    fields: [shiftRequests.requesterId],
    references: [users.id],
    relationName: 'requestRequester',
  }),
  targetEmployee: one(users, {
    fields: [shiftRequests.targetEmployeeId],
    references: [users.id],
    relationName: 'requestTargetEmployee',
  }),
  reviewer: one(users, {
    fields: [shiftRequests.reviewedBy],
    references: [users.id],
    relationName: 'requestReviewer',
  }),
  area: one(workAreas, {
    fields: [shiftRequests.areaId],
    references: [workAreas.id],
  }),
  shift: one(shifts, {
    fields: [shiftRequests.shiftId],
    references: [shifts.id],
    relationName: 'requestShift',
  }),
  targetShift: one(shifts, {
    fields: [shiftRequests.targetShiftId],
    references: [shifts.id],
    relationName: 'requestTargetShift',
  }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  recipient: one(users, {
    fields: [notifications.recipientId],
    references: [users.id],
  }),
}));

export const checklistTemplatesRelations = relations(checklistTemplates, ({ one, many }) => ({
  area: one(workAreas, {
    fields: [checklistTemplates.areaId],
    references: [workAreas.id],
  }),
  items: many(checklistTemplateItems),
}));

export const checklistTemplateItemsRelations = relations(checklistTemplateItems, ({ one }) => ({
  template: one(checklistTemplates, {
    fields: [checklistTemplateItems.templateId],
    references: [checklistTemplates.id],
  }),
}));

export const shiftReportsRelations = relations(shiftReports, ({ one, many }) => ({
  shift: one(shifts, {
    fields: [shiftReports.shiftId],
    references: [shifts.id],
  }),
  employee: one(users, {
    fields: [shiftReports.employeeId],
    references: [users.id],
  }),
  area: one(workAreas, {
    fields: [shiftReports.areaId],
    references: [workAreas.id],
  }),
  template: one(checklistTemplates, {
    fields: [shiftReports.templateId],
    references: [checklistTemplates.id],
  }),
  attachments: many(shiftReportAttachments),
  amendments: many(shiftReportAmendments),
}));

export const shiftReportAttachmentsRelations = relations(shiftReportAttachments, ({ one }) => ({
  report: one(shiftReports, {
    fields: [shiftReportAttachments.reportId],
    references: [shiftReports.id],
  }),
}));

export const shiftReportAmendmentsRelations = relations(shiftReportAmendments, ({ one }) => ({
  report: one(shiftReports, {
    fields: [shiftReportAmendments.reportId],
    references: [shiftReports.id],
  }),
}));

export const roomsRelations = relations(rooms, ({ many }) => ({
  reservations: many(reservations),
}));

export const guestsRelations = relations(guests, ({ many }) => ({
  reservations: many(reservations),
}));

export const reservationsRelations = relations(reservations, ({ one, many }) => ({
  guest: one(guests, {
    fields: [reservations.guestId],
    references: [guests.id],
  }),
  room: one(rooms, {
    fields: [reservations.roomId],
    references: [rooms.id],
  }),
  creator: one(users, {
    fields: [reservations.createdBy],
    references: [users.id],
  }),
  payments: many(reservationPayments),
}));

export const reservationPaymentsRelations = relations(reservationPayments, ({ one }) => ({
  reservation: one(reservations, {
    fields: [reservationPayments.reservationId],
    references: [reservations.id],
  }),
  recorder: one(users, {
    fields: [reservationPayments.recordedBy],
    references: [users.id],
  }),
}));
