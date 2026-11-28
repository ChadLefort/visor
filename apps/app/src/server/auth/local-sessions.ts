import type { AuthenticationSource } from '@visor/shared/auth';
import { and, eq, inArray, like, ne, notExists } from 'drizzle-orm';

import type { OwnedStore } from '~/server/database/owned-store';
import {
  deviceBinding,
  mcpClients,
  session,
  sessionContext,
  verification,
} from '~/server/database/schema';

export const revokeSessionsBySource = (
  store: Pick<OwnedStore, 'db'>,
  ownerId: string,
  source: AuthenticationSource,
  currentSessionId?: string,
) => {
  const matching = store.db
    .select({ id: sessionContext.sessionId })
    .from(sessionContext)
    .innerJoin(session, eq(session.id, sessionContext.sessionId))
    .where(
      and(
        eq(session.userId, ownerId),
        eq(sessionContext.source, source),
        currentSessionId ? ne(session.id, currentSessionId) : undefined,
      ),
    )
    .all();

  if (!matching.length) return;

  store.db
    .delete(session)
    .where(
      inArray(
        session.id,
        matching.map((item) => item.id),
      ),
    )
    .run();
};

/** Revokes every signed-in session except trusted-local sessions (and an optional current session). */
export const revokeNonLocalSessions = (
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

/** Forgets every browser and phone that asked to skip two-factor codes. */
export const forgetTrustedBrowsers = (store: Pick<OwnedStore, 'db'>, ownerId: string) => {
  store.db
    .delete(verification)
    .where(and(like(verification.identifier, 'trust-device-%'), eq(verification.value, ownerId)))
    .run();
};

/**
 * What a new password ends: sessions other than this machine's, browsers trusted to skip codes,
 * and every MCP client's token, which a stolen session could have made.
 */
export const endPasswordTrust = (
  store: Pick<OwnedStore, 'db'>,
  ownerId: string,
  currentSessionId?: string,
) => {
  revokeNonLocalSessions(store, ownerId, currentSessionId);
  forgetTrustedBrowsers(store, ownerId);
  store.db.delete(mcpClients).run();
};

/**
 * Ends every trusted-local session and turns off every device binding the owner has. Offline
 * enrollment and online revocation both call it inside their profile transaction.
 */
export const disableLocalTrust = (store: Pick<OwnedStore, 'db'>, ownerId: string) => {
  revokeSessionsBySource(store, ownerId, 'trusted-local');
  store.db
    .update(deviceBinding)
    .set({ enabled: false })
    .where(eq(deviceBinding.ownerId, ownerId))
    .run();
};
