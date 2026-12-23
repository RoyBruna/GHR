import { notificationsRepository, withAuthContext } from '@ghr/db';
import type {
  ListNotificationsQuery,
  MarkNotificationsReadInput,
  NotificationDto,
  PaginatedResult,
} from '@ghr/shared';
import type { AuthenticatedSession, CoreDeps } from '../../types';

export async function listNotificationsUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  query: ListNotificationsQuery,
): Promise<PaginatedResult<NotificationDto> & { unreadCount: number }> {
  return withAuthContext(
    deps.db,
    session.actor,
    (tx) => notificationsRepository.listForRecipient(tx, session.actor.userId, query),
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function markNotificationsReadUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  input: MarkNotificationsReadInput,
): Promise<{ updatedCount: number }> {
  return withAuthContext(
    deps.db,
    session.actor,
    (tx) => notificationsRepository.markRead(tx, session.actor.userId, input),
    { enforceAppRole: deps.enforceAppRole },
  );
}
