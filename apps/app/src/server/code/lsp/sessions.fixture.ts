import { createLspSessions } from './sessions';
import type { LspSessions } from './sessions';

export const createTrackedLspSessions = (options?: Parameters<typeof createLspSessions>[0]) => {
  const sessions = createLspSessions(options);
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
