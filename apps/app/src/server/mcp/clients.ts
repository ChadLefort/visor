import { randomUUID } from 'node:crypto';

const MAX_CLIENTS = 256;

// Maps 2025-era Mcp-Session-Id headers back to the clientInfo.name sent during initialize.
export const createClients = () => {
  const names = new Map<string, string>();

  return {
    begin: (name: string) => {
      const session = randomUUID();

      if (names.size >= MAX_CLIENTS) {
        const oldest = names.keys().next().value;

        if (oldest !== undefined) names.delete(oldest);
      }

      names.set(session, name);

      return session;
    },
    nameOf: (session: string | null) => {
      if (!session) return undefined;

      const name = names.get(session);

      if (name === undefined) return undefined;

      names.delete(session);
      names.set(session, name);

      return name;
    },
  };
};

export type Clients = ReturnType<typeof createClients>;
