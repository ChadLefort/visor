import {
  PANE_HOST_LIMIT,
  PANES_COMMAND_MS,
  PanesResultSchema,
} from '@visor/shared/panes/window-panes';
import type { PanesCommand, PanesOutput, PanesParameters } from '@visor/shared/panes/window-panes';
import { parseRequest, RequestError } from '@visor/shared/responses';

import { admitsSessionHost, ownedSessionHost } from '~/lib/http/session-hosts.server';
import { createSerial } from '~/server/runtime/serialize';

export type PaneDelivery =
  | { outcome: 'answered'; output: PanesOutput }
  | { outcome: 'unavailable' }
  | { outcome: 'uncertain' };

type Pending = {
  id: string;
  dispatched: boolean;
  finish: (output?: PanesOutput) => void;
};

type Host = {
  id: string;
  session: string;
  activeAt: number;
  send: (command: PanesCommand) => boolean;
  end: () => void;
  pending?: Pending;
};

type Opening = Pick<Host, 'id' | 'session' | 'send' | 'end'>;

const notYours = () => new RequestError('not-found', 'That Mac window is not connected.');

const latestHost = (hosts: ReadonlyMap<string, Host>) =>
  [...hosts.values()].reduce<Host | undefined>(
    (best, host) => (!best || host.activeAt > best.activeAt ? host : best),
    undefined,
  );

const sendToHost = (
  host: Host,
  command: PanesParameters,
  now: () => number,
  signal?: AbortSignal,
) =>
  new Promise<PaneDelivery>((resolve) => {
    const pending: Pending = {
      id: crypto.randomUUID(),
      dispatched: false,
      finish: (output) => {
        if (host.pending !== pending) return;

        host.pending = undefined;
        clearTimeout(timeout);
        signal?.removeEventListener('abort', lapsed);

        if (output) resolve({ outcome: 'answered', output });
        else resolve({ outcome: pending.dispatched ? 'uncertain' : 'unavailable' });
      },
    };

    const lapsed = () => pending.finish();
    const timeout = setTimeout(lapsed, PANES_COMMAND_MS);

    host.pending = pending;
    signal?.addEventListener('abort', lapsed, { once: true });
    pending.dispatched = host.send({
      id: pending.id,
      expiresAt: now() + PANES_COMMAND_MS,
      command,
    });

    if (!pending.dispatched) pending.finish();
  });

const raceQueuedAbort = (
  delivery: Promise<PaneDelivery>,
  hasBegun: () => boolean,
  signal?: AbortSignal,
) => {
  if (!signal) return delivery;

  const leftWaiting = new Promise<PaneDelivery>((resolve) => {
    signal.addEventListener(
      'abort',
      () => {
        if (!hasBegun()) resolve({ outcome: 'unavailable' });
      },
      { once: true },
    );
  });

  return Promise.race([delivery, leftWaiting]);
};

const openHost = (hosts: Map<string, Host>, opening: Opening, now: () => number) => {
  const before = hosts.get(opening.id);
  const host: Host = { ...opening, activeAt: now() };

  hosts.set(host.id, host);
  before?.pending?.finish();
  before?.end();

  return () => {
    if (hosts.get(host.id) !== host) return;

    hosts.delete(host.id);
    host.pending?.finish();
  };
};

const submitHostResult = (hosts: ReadonlyMap<string, Host>, session: string, input: unknown) => {
  const result = parseRequest(PanesResultSchema, input, 'Provide a valid panes result.');
  const pending = ownedSessionHost(hosts, result.host, session, notYours).pending;

  if (!pending?.dispatched || pending.id !== result.id) throw notYours();

  pending.finish(result.output);
};

export const createPaneHosts = ({ now = Date.now }: { now?: () => number } = {}) => {
  const hosts = new Map<string, Host>();
  const inTurn = createSerial();

  return {
    connected: () => hosts.size > 0,
    admits: (id: string, session: string) => admitsSessionHost(hosts, id, session, PANE_HOST_LIMIT),
    open: (opening: Opening) => openHost(hosts, opening, now),
    active: (session: string, id: string) => {
      ownedSessionHost(hosts, id, session, notYours).activeAt = now();
    },
    result: (session: string, input: unknown) => submitHostResult(hosts, session, input),
    execute: (command: PanesParameters, signal?: AbortSignal): Promise<PaneDelivery> => {
      let begun = false;

      const delivery = inTurn(async (): Promise<PaneDelivery> => {
        begun = true;

        const host = latestHost(hosts);

        if (!host || signal?.aborted) return { outcome: 'unavailable' };

        return sendToHost(host, command, now, signal);
      });

      return raceQueuedAbort(delivery, () => begun, signal);
    },
    close: () => {
      for (const host of hosts.values()) {
        hosts.delete(host.id);
        host.pending?.finish();
        host.end();
      }
    },
  };
};

export type PaneHosts = ReturnType<typeof createPaneHosts>;
