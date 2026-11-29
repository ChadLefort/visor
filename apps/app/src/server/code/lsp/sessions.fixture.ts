import { createLspSessions } from './sessions';
import type { LspSessions } from './sessions';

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
