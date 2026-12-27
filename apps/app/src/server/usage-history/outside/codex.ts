import { join } from 'node:path';

import { LooseCountSchema, LooseTextSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { homeDirectory } from '~/server/runtime/home';

import type { SessionLogs } from './session-logs';

const LineSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('session_meta'),
    payload: z.object({ id: z.string(), cwd: LooseTextSchema }),
  }),
  z.object({ type: z.literal('turn_context'), payload: z.object({ model: z.string() }) }),
  z.object({
    type: z.literal('event_msg'),
    timestamp: z.iso.datetime(),
    payload: z.object({
      type: z.literal('token_count'),
      info: z.object({
        total_token_usage: z.object({ total_tokens: z.number() }),
        last_token_usage: z.object({
          input_tokens: LooseCountSchema,
          cached_input_tokens: LooseCountSchema,
          cache_write_input_tokens: LooseCountSchema,
          output_tokens: LooseCountSchema,
        }),
      }),
    }),
  }),
]);

export const codexLogs: SessionLogs = {
  folders: (env) => {
    const codex = env.CODEX_HOME || join(homeDirectory(env), '.codex');

    return [join(codex, 'sessions'), join(codex, 'archived_sessions')];
  },
  marks: ['"session_meta"', '"turn_context"', '"token_count"'],
  reader: () => {
    let session: { id: string; cwd: string } | undefined;
    let model = 'unknown';

    return (line) => {
      const { data } = z.safeParse(LineSchema, line);

      if (data?.type === 'session_meta') session ??= data.payload;

      if (data?.type === 'turn_context') model = data.payload.model;

      if (data?.type !== 'event_msg' || !session) return [];

      const { total_token_usage: total, last_token_usage: last } = data.payload.info;

      return [
        {
          // oxlint-disable-next-line visor/comments -- what Codex writes to its logs
          // Codex repeats a count when nothing was spent since, and then the session's total is the same.
          id: `${session.id}:${total.total_tokens}`,
          session: session.id,
          cwd: session.cwd,
          at: Date.parse(data.timestamp),
          provider: 'openai-codex',
          model,
          usage: {
            input: last.input_tokens - last.cached_input_tokens - last.cache_write_input_tokens,
            output: last.output_tokens,
            cacheRead: last.cached_input_tokens,
            cacheWrite: last.cache_write_input_tokens,
          },
        },
      ];
    };
  },
};
