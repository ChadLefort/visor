import { join } from 'node:path';

import { LooseCountSchema, LooseTextSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { homeDirectory } from '~/server/runtime/home';

import type { LoggedResponse, SessionLogs } from './session-logs';

const TokensSchema = z.object({
  inputTokens: LooseCountSchema,
  outputTokens: LooseCountSchema,
  cacheReadTokens: LooseCountSchema,
  cacheWriteTokens: LooseCountSchema,
});

type Tokens = z.infer<typeof TokensSchema>;

const EventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('session.start'),
    data: z.object({
      sessionId: z.string(),
      context: z.optional(z.object({ cwd: LooseTextSchema })),
    }),
  }),
  z.object({
    type: z.literal('session.usage_record'),
    id: z.string(),
    timestamp: z.iso.datetime(),
    data: z.object({
      usage: z.extend(TokensSchema, {
        model: z.string(),
        accounting: z.optional(z.object({ sourceSessionId: z.string(), sequence: z.number() })),
      }),
    }),
  }),
  z.object({
    type: z.literal('session.shutdown'),
    id: z.string(),
    timestamp: z.iso.datetime(),
    data: z.object({
      modelMetrics: z.record(z.string(), z.object({ usage: TokensSchema })),
      usageAccountingWatermarks: z.catch(z.record(z.string(), z.number()), {}),
    }),
  }),
]);

const NOTHING: Tokens = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};

const since = (before: Tokens, total: Tokens): Tokens => ({
  inputTokens: total.inputTokens - before.inputTokens,
  outputTokens: total.outputTokens - before.outputTokens,
  cacheReadTokens: total.cacheReadTokens - before.cacheReadTokens,
  cacheWriteTokens: total.cacheWriteTokens - before.cacheWriteTokens,
});

const usageOf = (tokens: Tokens): LoggedResponse['usage'] => ({
  input: tokens.inputTokens - tokens.cacheReadTokens - tokens.cacheWriteTokens,
  output: tokens.outputTokens,
  cacheRead: tokens.cacheReadTokens,
  cacheWrite: tokens.cacheWriteTokens,
});

const createShutdownTotals = () => {
  const totals = new Map<string, Tokens>();

  return (model: string, total: Tokens) => {
    const spent = since(totals.get(model) ?? NOTHING, total);

    totals.set(model, total);

    // oxlint-disable-next-line visor/comments -- older Copilot CLI versions
    // Older versions start a resumed session's totals from zero again.
    return Object.values(spent).some((count) => count < 0) ? total : spent;
  };
};

export const copilotLogs: SessionLogs = {
  folders: (env) => [
    join(env.COPILOT_HOME || join(homeDirectory(env), '.copilot'), 'session-state'),
  ],
  marks: ['"session.start"', '"session.usage_record"', '"session.shutdown"'],
  reader: () => {
    const spentSince = createShutdownTotals();
    let session: { session: string; cwd: string } | undefined;
    let recordsRequests = false;

    return (line) => {
      const { data: event } = z.safeParse(EventSchema, line);

      if (event?.type === 'session.start') {
        session ??= { session: event.data.sessionId, cwd: event.data.context?.cwd ?? '' };
      }

      if (!event || !session || event.type === 'session.start') return [];

      const { id } = event;
      const said = { ...session, at: Date.parse(event.timestamp), provider: 'github-copilot' };

      if (event.type === 'session.usage_record') {
        const { model, accounting, ...tokens } = event.data.usage;

        recordsRequests = true;

        // oxlint-disable-next-line visor/comments -- what Copilot's CLI writes to its logs
        // A request can be recorded in several sessions' files, each time with the same accounting.
        const request = accounting ? `${accounting.sourceSessionId}:${accounting.sequence}` : id;

        return [{ ...said, id: request, model, usage: usageOf(tokens) }];
      }

      // oxlint-disable-next-line visor/comments -- what Copilot's CLI writes to its logs
      // A shutdown's totals repeat the requests already recorded, which older versions didn't record.
      // Its watermarks say the same of requests recorded in another session's file.
      recordsRequests ||= Object.values(event.data.usageAccountingWatermarks).some(Boolean);

      if (recordsRequests) return [];

      return Object.entries(event.data.modelMetrics).map(([model, { usage }]) => ({
        ...said,
        id: `${id}:${model}`,
        model,
        usage: usageOf(spentSince(model, usage)),
      }));
    };
  },
};
