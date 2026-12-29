import { setTimeout as delay } from 'node:timers/promises';

import { getLogger } from '@logtape/logtape';
import { RequestError } from '@visor/shared/responses';
import { backoffDelay, SSE_BACKOFF_MAX_MS } from '@visor/shared/streams/transport';
import type { VmSetupStep, VmState } from '@visor/shared/vms/vm-protocol';

import type { Guest, openGuest, OpenOptions } from './guest';

const logger = getLogger(['visor', 'vm-visors']);

type Options = Pick<
  OpenOptions,
  'profile' | 'visor' | 'ports' | 'capabilities' | 'owner' | 'busy'
> & {
  open: typeof openGuest;
  follow: (vm: string, guest: Guest) => Promise<void>;
  needed: (vm: string) => Promise<boolean>;
  pause: (ms: number, signal: AbortSignal) => Promise<void>;
  changed: () => void;
};

export const pauseFor: Options['pause'] = (ms, signal) =>
  delay(ms, undefined, { signal, ref: false }).catch((error: unknown) => {
    if (!signal.aborted) throw error;
  });

type Asked = {
  wakes?: boolean;
  makes?: boolean;
};

type Opening = { guest: Promise<Guest>; wakes: boolean; makes: boolean; ready?: true };

type RetryOptions = Pick<Options, 'needed' | 'pause'> & {
  resume: (vm: string) => void;
  signal: AbortSignal;
};

const createRetries = ({ needed, pause, resume, signal }: RetryOptions) => {
  const waiting = new Set<string>();
  const failures = new Map<string, number>();

  const retry = async (vm: string) => {
    if (waiting.has(vm) || signal.aborted) return;

    const failed = failures.get(vm) ?? 0;

    waiting.add(vm);
    failures.set(vm, failed + 1);
    await pause(backoffDelay(failed), signal);
    waiting.delete(vm);

    if (!signal.aborted && (await needed(vm))) resume(vm);
  };

  return {
    startOver: (vm: string) => failures.delete(vm),
    again: (vm: string) => {
      retry(vm).catch((error: unknown) => {
        logger.error('Stopped connecting to the VM at {vm}: {error}', { vm, error });
      });
    },
  };
};

const createStates = (changed: () => void) => {
  const states = new Map<string, VmState>();

  return {
    of: (vm: string) => states.get(vm),
    set: (vm: string, state: VmState | undefined) => {
      if (states.get(vm) === state) return;

      if (state) states.set(vm, state);
      else states.delete(vm);

      changed();
    },
  };
};

const failedWith = (error: unknown, code: RequestError['code']) =>
  error instanceof RequestError && error.code === code;

const closeAll = async (openings: Iterable<Opening>) => {
  const opened = await Promise.allSettled([...openings].map(({ guest }) => guest));

  for (const guest of opened) if (guest.status === 'fulfilled') guest.value.close();
};

type Connected = { guests: Map<string, Opening>; states: ReturnType<typeof createStates> };

const hangUp = (vm: string, { guests, states }: Connected) => {
  const opening = guests.get(vm);

  guests.delete(vm);
  states.set(vm, undefined);

  if (opening) void closeAll([opening]);
};

const covers = (opening: Opening, { wakes, makes }: Asked) =>
  (!wakes || opening.wakes) && (!makes || opening.makes);

const isStarting = (opening?: Opening) => Boolean(opening?.wakes && !opening.ready);

export const createGuests = ({ open, follow, needed, pause, changed, ...options }: Options) => {
  const guests = new Map<string, Opening>();
  const states = createStates(changed);
  const closing = new AbortController();

  const resume = (vm: string) => {
    if (!closing.signal.aborted && !guests.has(vm)) void connect(vm, {});
  };

  const retries = createRetries({ needed, pause, resume, signal: closing.signal });

  const connect = (vm: string, { wakes = false, makes = false }: Asked) => {
    const guest = open(vm, {
      ...options,
      makes,
      starts: wakes,
      onStep: (step: VmSetupStep) => states.set(vm, step),
      signal: closing.signal,
    }).then(
      (opened) => {
        opening.ready = true;
        states.set(vm, undefined);

        return opened;
      },
      (error: unknown) => {
        states.set(vm, failedWith(error, 'vm-stopped') ? 'stopped' : undefined);

        throw error;
      },
    );

    const opening: Opening = { guest, wakes, makes };

    const forget = () => {
      if (guests.get(vm) !== opening) return;

      guests.delete(vm);

      if (opening.ready && !closing.signal.aborted) changed();
    };

    const failed = (error: unknown) => {
      forget();

      if (failedWith(error, 'vm-stopped') || failedWith(error, 'not-found')) {
        retries.startOver(vm);
      } else if (!closing.signal.aborted) {
        logger.warning('Couldn’t connect to the VM at {vm}: {error}', { vm, error });
        retries.again(vm);
      }
    };

    const keepUp = async (opened: Guest) => {
      const since = Date.now();

      void opened.exited.then(forget);

      try {
        await follow(vm, opened);
      } catch (error) {
        if (!closing.signal.aborted) {
          logger.info('The VM at {vm} disconnected: {error}', { vm, error });
        }
      } finally {
        forget();
        opened.close();
      }

      if (Date.now() - since > SSE_BACKOFF_MAX_MS) retries.startOver(vm);

      retries.again(vm);
    };

    guests.set(vm, opening);
    guest.then(keepUp, failed);

    return guest;
  };

  const to = async (vm: string, asked: Asked = {}): Promise<Guest> => {
    const current = guests.get(vm);

    if (!current) return connect(vm, asked);

    return covers(current, asked) ? current.guest : current.guest.catch(() => to(vm, asked));
  };

  return {
    stateOf: states.of,
    forget: (vm: string) => hangUp(vm, { guests, states }),
    ready: (vm: string) => Boolean(guests.get(vm)?.ready),
    starting: (vm: string) => isStarting(guests.get(vm)),
    signal: closing.signal,
    to,
    resume,
    close: async () => {
      closing.abort();

      await closeAll(guests.values());
    },
  };
};

export type Guests = ReturnType<typeof createGuests>;
