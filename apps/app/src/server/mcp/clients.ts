import { randomUUID } from 'node:crypto';

/**
 * The names clients gave in their 2025 handshake, by the session id they're handed in answer. That
 * protocol sends the name once, in `initialize`, and a client repeats the id on every call after it.
 */
export const createClients = () => {
  const names = new Map<string, string>();

  return {
    begin: (name: string) => {
      const session = randomUUID();

      names.set(session, name);

      return session;
    },
    nameOf: (session: string | null) => (session ? names.get(session) : undefined),
  };
};

export type Clients = ReturnType<typeof createClients>;
