import { and, eq, inArray, ne, notExists } from 'drizzle-orm';

import type { OwnedStore } from '@/server/database/owned-store';
import { deviceBinding, session, sessionContext } from '@/server/database/schema';

export const revokePasswordSessions = (
  store: Pick<OwnedStore, 'db'>,
  ownerId: string,
  currentSessionId?: string,
) => {
  store.db
    .delete(session)
    .where(
      and(
        eq(session.userId, ownerId),
        currentSessionId ? ne(session.id, currentSessionId) : undefined,
        notExists(
          store.db
            .select({ id: sessionContext.sessionId })
            .from(sessionContext)
            .where(
              and(
                eq(sessionContext.sessionId, session.id),
                eq(sessionContext.source, 'trusted-local'),
              ),
            ),
        ),
      ),
    )
    .run();
};

const revokeTrustedLocalSessions = (store: Pick<OwnedStore, 'db'>, ownerId: string) => {
  const localSessions = store.db
    .select({ id: sessionContext.sessionId })
    .from(sessionContext)
    .innerJoin(session, eq(session.id, sessionContext.sessionId))
    .where(and(eq(session.userId, ownerId), eq(sessionContext.source, 'trusted-local')))
    .all();

  if (!localSessions.length) return;

  store.db
    .delete(session)
    .where(
      inArray(
        session.id,
        localSessions.map((item) => item.id),
      ),
    )
    .run();
};

/**
 * Ends every trusted-local session and turns off every device binding the owner has. Offline
 * enrollment and online revocation both call it inside their profile transaction.
 */
export const disableLocalTrust = (store: Pick<OwnedStore, 'db'>, ownerId: string) => {
  revokeTrustedLocalSessions(store, ownerId);
  store.db
    .update(deviceBinding)
    .set({ enabled: false })
    .where(eq(deviceBinding.ownerId, ownerId))
    .run();
};
