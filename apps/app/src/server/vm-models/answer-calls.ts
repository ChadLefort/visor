import type { AssistantMessage } from '@earendil-works/pi-ai';
import { getLogger } from '@logtape/logtape';
import { BoundedBodyError, readBoundedJson } from '@visor/shared/bounded-body';
import { RequestError } from '@visor/shared/responses';

import { within } from '~/server/cache/promises';
import { createSerial } from '~/server/runtime/serialize';
import { answerOf } from '~/server/vm-visors/answers';
import type { Guest } from '~/server/vm-visors/guest';
import { GUEST_MODEL_CALLS_PATH } from '~/server/vm-visors/guest-route';

import { CALL_BYTES, ModelCallSchema, WaitingCallsSchema } from './call';
import type { ModelCall } from './call';
import { noUsage } from './history';
import { runCall } from './run-call';
import type { RunCall } from './run-call';

const logger = getLogger(['visor', 'vm-models']);

const AT_ONCE = 16;
const RETRY_MS = 5000;
const LIST_MS = 30_000;
const FETCH_MS = 5 * 60_000;
const CLOSE_MS = 3000;

const WRAPPER_BYTES = 4096;

const UNREADABLE =
  'Visor on your computer couldn’t read this request. Start a new chat, or update the VM’s Visor.';

type UsedInVm = {
  vm: string;
  chat: string | undefined;
  provider: string;
  model: string;
  message: AssistantMessage;
};

type Options = Pick<RunCall, 'models' | 'offered' | 'pingMs'> & {
  count: (used: UsedInVm) => Promise<void>;
  retryMs?: number;
};

type Line = {
  guest: Guest;
  connected: AbortSignal;
  taken: Set<string>;
  more: boolean;
  reading: boolean;
  again: boolean;
  oneByOne: ReturnType<typeof createSerial>;
};

const refused = (reason: string) =>
  `data: ${JSON.stringify({ type: 'error', reason: 'error', errorMessage: reason, usage: noUsage() })}\n\n`;

const isGone = (error: unknown) =>
  error instanceof RequestError && error.code === 'invalid-request';

const isUnreadable = (error: unknown) =>
  error instanceof BoundedBodyError &&
  (error.reason === 'malformed' || error.reason === 'too-large');

const fetchCall = async (guest: Guest, path: string, signal: AbortSignal) => {
  const response = await guest.request(path, { signal });

  if (!response.ok) await answerOf(response);

  const asked = await readBoundedJson(response.body, {
    limit: CALL_BYTES + WRAPPER_BYTES,
    signal,
  }).catch((error: unknown) => {
    if (isUnreadable(error)) return undefined;

    throw error;
  });

  return ModelCallSchema.safeParse(asked).data;
};

const createReplies = ({ count, ...options }: Omit<Options, 'retryMs'>) => {
  const running = new Set<Promise<void>>();

  return {
    to: (vm: string, asked: ModelCall | undefined, signal: AbortSignal) => {
      if (!asked) return refused(UNREADABLE);

      const counted: RunCall['counted'] = async ({ provider, id }, message) => {
        await count({ vm, chat: asked.chat, provider, model: id, message }).catch(() => {
          logger.warning('Couldn’t count what a call from the VM at {vm} used.', { vm });
        });
      };

      const { reply, ended } = runCall(vm, asked, { ...options, counted, signal });

      running.add(ended);
      void ended.then(() => running.delete(ended));

      return reply;
    },
    counted: () => within<unknown>(Promise.all(running), CLOSE_MS, undefined),
  };
};

type Answering = { closing: AbortSignal; replies: ReturnType<typeof createReplies> };

const whileConnected = ({ connected }: Line, closing: AbortSignal, ms: number) =>
  AbortSignal.any([closing, connected, AbortSignal.timeout(ms)]);

const answer = async ({ closing, replies }: Answering, vm: string, line: Line, id: string) => {
  const { guest } = line;
  const path = `${GUEST_MODEL_CALLS_PATH}/${id}`;

  const asked = await line.oneByOne(() =>
    fetchCall(guest, path, whileConnected(line, closing, FETCH_MS)),
  );

  const left = new AbortController();

  try {
    // oxlint-disable-next-line visor/comments -- the VM answers this only once the reply is over or nobody waits for it
    await answerOf(
      await guest.request(path, {
        method: 'POST',
        body: replies.to(vm, asked, AbortSignal.any([closing, left.signal])),
        signal: closing,
      }),
    );
  } finally {
    left.abort();
  }
};

export const createModelCallAnswers = ({ retryMs = RETRY_MS, ...options }: Options) => {
  const lines = new Map<string, Line>();
  const closing = new AbortController();
  const replies = createReplies(options);

  const isOpen = ({ connected }: Line) => !closing.signal.aborted && !connected.aborted;

  const read = async (vm: string, line: Line) => {
    const signal = whileConnected(line, closing.signal, LIST_MS);

    const { calls } = WaitingCallsSchema.parse(
      await answerOf(await line.guest.request(GUEST_MODEL_CALLS_PATH, { signal })),
    );

    line.more = false;

    for (const id of calls) {
      if (line.taken.has(id)) continue;

      if (line.taken.size >= AT_ONCE) {
        line.more = true;
        break;
      }

      line.taken.add(id);
      void take(vm, line, id);
    }
  };

  const look = async (vm: string, line: Line) => {
    line.again = true;

    if (line.reading) return;

    line.reading = true;

    while (line.again && isOpen(line)) {
      line.again = false;

      try {
        await read(vm, line);
      } catch (error) {
        if (closing.signal.aborted) break;

        logger.info('Couldn’t read which models the VM at {vm} asks for: {error}', { vm, error });
        await Bun.sleep(retryMs);
        line.again = true;
      }
    }

    line.reading = false;
  };

  const take = async (vm: string, line: Line, id: string) => {
    try {
      await answer({ closing: closing.signal, replies }, vm, line, id);
    } catch (error) {
      if (!closing.signal.aborted && !isGone(error)) {
        logger.info('A model call from the VM at {vm} was cut off: {error}', { vm, error });
        await Bun.sleep(retryMs);
        line.more = true;
      }
    } finally {
      line.taken.delete(id);
    }

    if (line.more) void look(vm, line);
  };

  return {
    hear: (vm: string, guest: Guest, connected: AbortSignal) => {
      const line = lines.get(vm) ?? {
        guest,
        connected,
        taken: new Set(),
        more: false,
        reading: false,
        again: false,
        oneByOne: createSerial(),
      };

      Object.assign(line, { guest, connected });
      lines.set(vm, line);
      void look(vm, line);
    },
    close: async () => {
      closing.abort();
      await replies.counted();
    },
  };
};

export type ModelCallAnswers = ReturnType<typeof createModelCallAnswers>;
