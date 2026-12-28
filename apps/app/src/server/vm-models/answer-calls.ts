import type { AssistantMessage } from '@earendil-works/pi-ai';
import { getLogger } from '@logtape/logtape';
import { readBoundedJson } from '@visor/shared/bounded-body';
import { RequestError } from '@visor/shared/responses';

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
const FETCH_MS = 5 * 60_000;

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

type Line = { guest: Guest; taken: Set<string>; more: boolean };

const refused = (reason: string) =>
  `data: ${JSON.stringify({ type: 'error', reason: 'error', errorMessage: reason, usage: noUsage() })}\n\n`;

const isGone = (error: unknown) =>
  error instanceof RequestError && error.code === 'invalid-request';

const askedIn = async (response: Response) => {
  if (!response.ok) await answerOf(response);

  const asked = await readBoundedJson(response.body, {
    limit: 2 * CALL_BYTES,
    deadline: FETCH_MS,
  }).catch(() => undefined);

  return ModelCallSchema.safeParse(asked).data;
};

const answerTo = (
  vm: string,
  asked: ModelCall | undefined,
  { count, ...options }: Omit<Options, 'retryMs'> & Pick<RunCall, 'signal'>,
) => {
  if (!asked) return refused(UNREADABLE);

  const counted: RunCall['counted'] = async ({ provider, id }, message) => {
    await count({ vm, chat: asked.chat, provider, model: id, message }).catch(() => {
      logger.warning('Couldn’t count what a call from the VM at {vm} used.', { vm });
    });
  };

  return runCall(vm, asked, { ...options, counted });
};

export const createModelCallAnswers = ({ retryMs = RETRY_MS, ...options }: Options) => {
  const lines = new Map<string, Line>();
  const closing = new AbortController();

  const answer = async (vm: string, { guest }: Line, id: string) => {
    const path = `${GUEST_MODEL_CALLS_PATH}/${id}`;
    const asked = await askedIn(await guest.request(path));
    const left = new AbortController();

    try {
      // oxlint-disable-next-line visor/comments -- the VM answers this only once the reply is over or nobody waits for it
      await answerOf(
        await guest.request(path, {
          method: 'POST',
          body: answerTo(vm, asked, {
            ...options,
            signal: AbortSignal.any([closing.signal, left.signal]),
          }),
          signal: closing.signal,
        }),
      );
    } finally {
      left.abort();
    }
  };

  const read = async (vm: string, line: Line) => {
    const { calls } = WaitingCallsSchema.parse(
      await answerOf(await line.guest.request(GUEST_MODEL_CALLS_PATH)),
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

  const look = (vm: string, line: Line) => {
    read(vm, line).catch((error: unknown) => {
      logger.info('Couldn’t read which models the VM at {vm} asks for: {error}', { vm, error });
    });
  };

  const take = async (vm: string, line: Line, id: string) => {
    try {
      await answer(vm, line, id);
    } catch (error) {
      if (!closing.signal.aborted && !isGone(error)) {
        logger.info('A model call from the VM at {vm} was cut off: {error}', { vm, error });
        await Bun.sleep(retryMs);
        line.more = true;
      }
    } finally {
      line.taken.delete(id);
    }

    if (line.more && !closing.signal.aborted) look(vm, line);
  };

  return {
    hear: (vm: string, guest: Guest) => {
      const line = lines.get(vm) ?? { guest, taken: new Set(), more: false };

      line.guest = guest;
      lines.set(vm, line);
      look(vm, line);
    },
    close: () => closing.abort(),
  };
};

export type ModelCallAnswers = ReturnType<typeof createModelCallAnswers>;
