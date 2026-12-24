import type { AuthActor } from '@ghr/shared';
import { sql } from 'drizzle-orm';
import type { GhrDatabase, GhrTransaction } from './client';

export interface AuthContextOptions {
  enforceAppRole?: boolean;
}

export async function withAuthContext<T>(
  db: GhrDatabase,
  actor: AuthActor,
  fn: (tx: GhrTransaction) => Promise<T>,
  options?: AuthContextOptions,
): Promise<T> {
  const assignedAreas = Array.from(
    new Set([...actor.assignedAreaIds, ...(actor.primaryAreaId ? [actor.primaryAreaId] : [])]),
  );

  return db.transaction(async (tx) => {
    if (options?.enforceAppRole) {
      await tx.execute(sql`SET LOCAL ROLE ghr_app_role`);
    }
    await tx.execute(
      sql`SELECT
        set_config('app.bypass_rls', 'off', true),
        set_config('app.user_id', ${actor.userId}, true),
        set_config('app.user_role', ${actor.role}, true),
        set_config('app.is_front_desk', ${actor.isFrontDesk ? 'on' : 'off'}, true),
        set_config('app.managed_area_ids', ${actor.managedAreaIds.join(',')}, true),
        set_config('app.assigned_area_ids', ${assignedAreas.join(',')}, true)`,
    );
    return fn(tx);
  });
}

// Reserved exclusively for unauthenticated auth boundary flows (login, token verification, bootstrap).
export async function withSystemContext<T>(
  db: GhrDatabase,
  fn: (tx: GhrTransaction) => Promise<T>,
  options?: AuthContextOptions,
): Promise<T> {
  return db.transaction(async (tx) => {
    if (options?.enforceAppRole) {
      await tx.execute(sql`SET LOCAL ROLE ghr_app_role`);
    }
    await tx.execute(
      sql`SELECT
        set_config('app.bypass_rls', 'on', true),
        set_config('app.user_id', '', true),
        set_config('app.user_role', '', true),
        set_config('app.is_front_desk', 'off', true),
        set_config('app.managed_area_ids', '', true),
        set_config('app.assigned_area_ids', '', true)`,
    );
    return fn(tx);
  });
}
