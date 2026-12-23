import { randomUUID } from 'node:crypto';

import { RequestError } from '@visor/shared/responses';
import * as z from 'zod/mini';

import { saveBundle } from '~/server/link/trade';
import { LinkedRunBundleRequestSchema } from '~/server/orchestration/linked-runs';
import type { FetchBundle } from '~/server/orchestration/run-bundle';

const WAIT_MS = 30 * 60_000;

const AskSchema = z.object({
  id: z.string(),
  kind: z.literal('bundle'),
  body: z.object({ caller: z.string(), request: LinkedRunBundleRequestSchema }),
});

export type Ask = z.infer<typeof AskSchema>;

export const AsksSchema = z.object({ asks: z.array(AskSchema) });

export const AskAnswerSchema = z.union([
  z.object({ refused: z.string().check(z.maxLength(2000)) }),
  z.object({ empty: z.literal(true) }),
]);

type AskAnswer = z.infer<typeof AskAnswerSchema> | { file: true };

type OpenAsk = { ask: Ask; dest: string; settle: (answer: AskAnswer) => void };

const closed = () => new RequestError('not-found', 'Nothing here waits for that any more.');

export const createAsks = ({ waitMs = WAIT_MS }: { waitMs?: number } = {}) => {
  const open = new Map<string, OpenAsk>();
  const listeners = new Set<() => void>();

  const requireOpen = (id: string) => {
    const found = open.get(id);

    if (!found) throw closed();

    return found;
  };

  const answered = async (ask: Omit<Ask, 'id'>, dest: string) => {
    const { promise, resolve } = Promise.withResolvers<AskAnswer | undefined>();
    const id = randomUUID();
    const timer = setTimeout(() => resolve(undefined), waitMs);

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
    const answer = await answered({ kind: 'bundle', body: { caller, request } }, dest);

    if (!answer) throw new RequestError('unavailable', 'It wasn’t sent into this VM in time.');

    if ('refused' in answer) throw new RequestError('invalid-request', answer.refused);

    return 'file' in answer;
  };

  return {
    fetchBundle,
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

      await saveBundle(body, dest);
      settle({ file: true });
    },
  };
};

export type Asks = ReturnType<typeof createAsks>;
