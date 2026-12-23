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
    await tx.execute(sql`SELECT set_config('app.bypass_rls', 'off', true)`);
    await tx.execute(sql`SELECT set_config('app.user_id', ${actor.userId}, true)`);
    await tx.execute(sql`SELECT set_config('app.user_role', ${actor.role}, true)`);
    await tx.execute(
      sql`SELECT set_config('app.managed_area_ids', ${actor.managedAreaIds.join(',')}, true)`,
    );
    await tx.execute(
      sql`SELECT set_config('app.assigned_area_ids', ${assignedAreas.join(',')}, true)`,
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
    await tx.execute(sql`SELECT set_config('app.bypass_rls', 'on', true)`);
    await tx.execute(sql`SELECT set_config('app.user_id', '', true)`);
    await tx.execute(sql`SELECT set_config('app.user_role', '', true)`);
    await tx.execute(sql`SELECT set_config('app.managed_area_ids', '', true)`);
    await tx.execute(sql`SELECT set_config('app.assigned_area_ids', '', true)`);
    return fn(tx);
  });
}
