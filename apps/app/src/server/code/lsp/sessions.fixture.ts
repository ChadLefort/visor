import { createLspSessions, type LspSessions } from './sessions';

/** Sessions that also count how many of the servers they started are still running. */
export const createTrackedLspSessions = (limit?: number, idleMs?: number) => {
  const sessions = createLspSessions(limit, idleMs);
  const ids: string[] = [];

  return {
    ...sessions,
    open: (...args: Parameters<LspSessions['open']>) => {
      const id = sessions.open(...args);

      ids.push(id);

      return id;
    },
    size: () => ids.filter((id) => sessions.folder(id) !== undefined).length,
  };
};
