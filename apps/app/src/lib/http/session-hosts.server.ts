import type { RequestError } from '@visor/shared/responses';

type SessionHost = { session: string };

export const admitsSessionHost = (
  hosts: ReadonlyMap<string, SessionHost>,
  id: string,
  session: string,
  limit: number,
) => {
  const before = hosts.get(id);

  return before ? before.session === session : hosts.size < limit;
};

export const ownedSessionHost = <T extends SessionHost>(
  hosts: ReadonlyMap<string, T>,
  id: string,
  session: string,
  missing: () => RequestError,
) => {
  const host = hosts.get(id);

  if (!host || host.session !== session) throw missing();

  return host;
};
