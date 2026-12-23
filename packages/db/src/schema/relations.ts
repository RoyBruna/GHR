import { relations } from 'drizzle-orm';
import {
  auditLog,
  authTokens,
  sessions,
  shiftHistory,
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
