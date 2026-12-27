import { join } from 'node:path';

import { LooseCountSchema, LooseTextSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { piAgentDir } from '~/server/runtime/home';

import type { SessionLogs } from './session-logs';

const EntrySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('session'), id: z.string(), cwd: LooseTextSchema }),
  z.object({
    type: z.literal('message'),
    id: z.string(),
    message: z.object({
      role: z.literal('assistant'),
      provider: z.string(),
      model: z.string(),
      timestamp: z.number(),
      usage: z.object({
        input: LooseCountSchema,
        output: LooseCountSchema,
        cacheRead: LooseCountSchema,
        cacheWrite: LooseCountSchema,
        cacheWrite1h: LooseCountSchema,
        cost: z.object({ total: LooseCountSchema }),
      }),
    }),
  }),
]);

export const piLogs: SessionLogs = {
  folders: (env) => [join(piAgentDir(env), 'sessions')],
  marks: ['"type":"session"', '"usage"'],
  reader: () => {
    let session: { session: string; cwd: string } | undefined;

    return (line) => {
      const { data: entry } = z.safeParse(EntrySchema, line);

      if (entry?.type === 'session') session ??= { session: entry.id, cwd: entry.cwd };

      if (entry?.type !== 'message' || !session) return [];

      const { provider, model, timestamp, usage } = entry.message;
      const { cost, ...tokens } = usage;

      return [
        {
          ...session,
          // oxlint-disable-next-line visor/comments -- what Pi writes to a forked session
          // A forked session's file starts with copies of its parent's entries, IDs and times included.
          id: `${entry.id}:${timestamp}`,
          at: timestamp,
          provider,
          model,
          usage: tokens,
          cost: cost.total,
        },
      ];
    };
  },
};
