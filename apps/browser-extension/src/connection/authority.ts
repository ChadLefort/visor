import { logFailure } from '../log';

export type Revocation = { scope: 'pairing' } | { scope: 'tab' | 'control'; tabId: number };

export type Lease = { current: () => boolean };

// Decides which tab may still act. Every revocation kills its leases before any listener runs.
export const createAuthority = () => {
  let pairing = 0;
  const connections = new Map<number, number>();
  const controls = new Map<number, number>();
  const listeners: ((revocation: Revocation) => Promise<void> | void)[] = [];

  const bump = (revisions: Map<number, number>, tabId: number) =>
    revisions.set(tabId, (revisions.get(tabId) ?? 0) + 1);

  const pairingLease = (): Lease => {
    const issued = pairing;

    return { current: () => pairing === issued };
  };

  const tabLease = (revisions: Map<number, number>, tabId: number): Lease => {
    const paired = pairingLease();
    const issued = revisions.get(tabId);

    return { current: () => paired.current() && revisions.get(tabId) === issued };
  };

  const emit = (revocation: Revocation) =>
    Promise.all(listeners.map(async (listener) => listener(revocation)));

  return {
    pairing: pairingLease,
    connection: (tabId: number) => tabLease(connections, tabId),
    control: (tabId: number) => tabLease(controls, tabId),
    // Resolves once every listener has finished tearing down, so callers can wait for storage.
    revokePairing: async () => {
      pairing++;
      await emit({ scope: 'pairing' });
    },
    revokeTab: (tabId: number) => {
      bump(connections, tabId);
      bump(controls, tabId);
      void emit({ scope: 'tab', tabId }).catch(logFailure('could not finish disconnecting a tab'));
    },
    revokeControl: (tabId: number) => {
      bump(controls, tabId);
      void emit({ scope: 'control', tabId }).catch(logFailure('could not finish revoking control'));
    },
    // Any tab update makes in-flight connection work stale without disconnecting it.
    tabChanged: (tabId: number) => {
      bump(connections, tabId);
    },
    onRevoke: (listener: (revocation: Revocation) => Promise<void> | void) => {
      listeners.push(listener);
    },
  };
};

export type Authority = ReturnType<typeof createAuthority>;
