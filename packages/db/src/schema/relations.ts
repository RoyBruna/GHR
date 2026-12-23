import { relations } from 'drizzle-orm';
import { auditLog, authTokens, sessions, userAreaAssignments, users, workAreas } from './tables';

export const workAreasRelations = relations(workAreas, ({ many }) => ({
  primaryUsers: many(users),
  assignments: many(userAreaAssignments),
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
