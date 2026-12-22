import { setTimeout as delay } from 'node:timers/promises';

import { getLogger } from '@logtape/logtape';
import { RequestError } from '@visor/shared/responses';
import { backoffDelay, SSE_BACKOFF_MAX_MS } from '@visor/shared/streams/transport';
import type { VmDoing } from '@visor/shared/vms/vm-protocol';

import type { Guest, openGuest, OpenOptions } from './guest';

const logger = getLogger(['visor', 'vm-visors']);

type Options = Pick<OpenOptions, 'profile' | 'visor' | 'ports' | 'capabilities'> & {
  open: typeof openGuest;
  follow: (vm: string, guest: Guest) => Promise<void>;
  needed: (vm: string) => Promise<boolean>;
  pause: (ms: number, signal: AbortSignal) => Promise<void>;
};

export const pauseFor: Options['pause'] = (ms, signal) =>
  delay(ms, undefined, { signal, ref: false }).catch((error: unknown) => {
    if (!signal.aborted) throw error;
  });

type Asked = {
  setup?: string;
  wakes?: boolean;
  makes?: boolean;
};

type Opening = { guest: Promise<Guest>; wakes: boolean; makes: boolean };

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

export const createGuests = ({ open, follow, needed, pause, ...options }: Options) => {
  const guests = new Map<string, Opening>();
  const doing = new Map<string, VmDoing>();
  const closing = new AbortController();

  const resume = (vm: string) => {
    if (!closing.signal.aborted && !guests.has(vm)) void connect(vm, {});
  };

  const retries = createRetries({ needed, pause, resume, signal: closing.signal });

  const connect = (vm: string, { setup = vm, wakes = false, makes = false }: Asked) => {
    let last: VmDoing | undefined;

    const onStep = (step: VmDoing) => {
      last = step;
      doing.set(setup, step);
    };

    const guest = open(vm, {
      ...options,
      makes,
      starts: wakes,
      onStep,
      signal: closing.signal,
    }).finally(() => {
      if (last !== 'stopped') doing.delete(setup);
    });

    const opening = { guest, wakes, makes };

    const forget = () => {
      if (guests.get(vm) === opening) guests.delete(vm);
    };

    const failed = (error: unknown) => {
      forget();

      if (last === 'stopped' || (error instanceof RequestError && error.code === 'not-found')) {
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
          logger.warning('Lost the chats of the VM at {vm}: {error}', { vm, error });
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

    const enough = (!asked.wakes || current.wakes) && (!asked.makes || current.makes);

    return enough ? current.guest : current.guest.catch(() => to(vm, asked));
  };

  return {
    doing,
    to,
    resume,
    close: async () => {
      closing.abort();

      const opened = await Promise.allSettled([...guests.values()].map(({ guest }) => guest));

      for (const guest of opened) if (guest.status === 'fulfilled') guest.value.close();
    },
  };
};

export type Guests = ReturnType<typeof createGuests>;
