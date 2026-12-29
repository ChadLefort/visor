import { randomUUID } from 'node:crypto';

import { FROM_VM_PATHS, LINK_CHATS_PATH, LINK_REPOSITORY_PATH } from '@visor/shared/link/link';
import type { FromVmPath } from '@visor/shared/link/link';
import { RequestError } from '@visor/shared/responses';
import * as z from 'zod/mini';

import { saveBundle } from '~/server/link/trade';
import { LinkedRunBundleRequestSchema } from '~/server/orchestration/linked-runs';
import type { FetchBundle } from '~/server/orchestration/run-bundle';
import { TicketAnswers, TicketAskSchema } from '~/server/vm-tickets/ticket-asks';
import type { TicketAction, TicketAnswer, TicketAskOf } from '~/server/vm-tickets/ticket-asks';

const WAIT_MS = 30 * 60_000;
const CALL_MS = 150_000;
const BRIEF_CALL_MS = 15_000;
const PUBLISH_MS = 10 * 60_000;

const MOST_ASKS = 500;

const ticketAnswers: { [A in TicketAction]: z.core.$ZodType<TicketAnswer<A>> } = TicketAnswers;

const id = z.string().check(z.regex(/^[\w-]{1,64}$/));

const AskSchema = z.discriminatedUnion('kind', [
  z.object({
    id,
    kind: z.literal('bundle'),
    body: z.object({ caller: z.string(), request: LinkedRunBundleRequestSchema }),
  }),
  z.object({
    id,
    kind: z.literal('call'),
    body: z.object({ place: z.string(), path: z.enum(FROM_VM_PATHS), body: z.unknown() }),
  }),
  z.object({ id, kind: z.literal('ticket'), body: TicketAskSchema }),
]);

export type Ask = z.infer<typeof AskSchema>;

export const AsksSchema = z.object({ asks: z.array(AskSchema).check(z.maxLength(MOST_ASKS)) });

export const AskAnswerSchema = z.union([
  z.object({ refused: z.string().check(z.maxLength(2000)) }),
  z.object({ empty: z.literal(true) }),
  z.object({ away: z.string().check(z.maxLength(2000)) }),
  z.object({ answer: z.looseObject({}) }),
]);

type AskAnswer = z.infer<typeof AskAnswerSchema> | { file: true };

type Asked = Ask extends infer Each ? (Each extends Ask ? Omit<Each, 'id'> : never) : never;

type OpenAsk = { ask: Ask; dest?: string | undefined; settle: (answer?: AskAnswer) => void };

const closed = () => new RequestError('not-found', 'Nothing here waits for that any more.');

export const createAsks = ({ waitMs = WAIT_MS }: { waitMs?: number } = {}) => {
  const open = new Map<string, OpenAsk>();
  const listeners = new Set<() => void>();
  let ended = false;

  const requireOpen = (id: string) => {
    const found = open.get(id);

    if (!found) throw closed();

    return found;
  };

  const answered = async (ask: Asked, ms: number, dest?: string) => {
    if (ended) return undefined;

    const { promise, resolve } = Promise.withResolvers<AskAnswer | undefined>();
    const id = randomUUID();
    const timer = setTimeout(() => resolve(undefined), ms);

    open.set(id, { ask: { id, ...ask }, dest, settle: resolve });

    for (const tell of listeners) tell();

    try {
      return await promise;
    } finally {
      clearTimeout(timer);
      open.delete(id);
    }
  };

  const fetchBundle: FetchBundle = async (caller, request, dest) => {
    const answer = await answered({ kind: 'bundle', body: { caller, request } }, waitMs, dest);

    if (!answer) throw new RequestError('unavailable', 'It wasn’t sent into this VM in time.');

    if ('refused' in answer) throw new RequestError('invalid-request', answer.refused);

    return 'file' in answer;
  };

  const answerTo = async (ask: Asked, ms: number) => {
    const answer = await answered(ask, ms);

    if (answer && 'refused' in answer) throw new RequestError('invalid-request', answer.refused);

    if (answer && 'answer' in answer) return answer.answer;

    throw new RequestError(
      'unavailable',
      answer && 'away' in answer ? answer.away : 'The Visor outside this VM didn’t answer in time.',
    );
  };

  return {
    fetchBundle,
    call: (body: { place: string; path: FromVmPath; body: unknown }) => {
      const brief = body.path === LINK_CHATS_PATH || body.path === LINK_REPOSITORY_PATH;

      return answerTo({ kind: 'call', body }, brief ? BRIEF_CALL_MS : CALL_MS);
    },
    ticket: async <A extends TicketAction>(
      action: A,
      ask: Omit<TicketAskOf<A>, 'action'>,
    ): Promise<TicketAnswer<A>> => {
      const body = z.parse(TicketAskSchema, { ...ask, action });

      const answer = await answerTo(
        { kind: 'ticket', body },
        action === 'publish' ? PUBLISH_MS : CALL_MS,
      );

      return z.parse(ticketAnswers[action], answer);
    },
    open: () => [...open.values()].map(({ ask }) => ask),
    watch: (listener: () => void) => {
      listeners.add(listener);

      if (open.size) listener();

      return () => {
        listeners.delete(listener);
      };
    },
    answer: (id: string, answer: AskAnswer) => requireOpen(id).settle(answer),
    keepFile: async (id: string, body: ReadableStream<Uint8Array> | null) => {
      const { dest, settle } = requireOpen(id);

      if (!dest) throw closed();

      await saveBundle(body, dest);
      settle({ file: true });
    },
    end: () => {
      ended = true;

      for (const { settle } of open.values()) settle();
    },
  };
};

export type Asks = ReturnType<typeof createAsks>;
