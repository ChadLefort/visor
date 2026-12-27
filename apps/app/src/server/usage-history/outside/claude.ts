import { join } from 'node:path';

import { LooseCountSchema, LooseTextSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { homeDirectory } from '~/server/runtime/home';

import type { SessionLogs } from './session-logs';

const ResponseSchema = z.object({
  type: z.literal('assistant'),
  sessionId: z.string(),
  cwd: LooseTextSchema,
  timestamp: z.iso.datetime(),
  message: z.object({
    id: z.string(),
    model: z.string(),
    usage: z.object({
      input_tokens: LooseCountSchema,
      output_tokens: LooseCountSchema,
      cache_read_input_tokens: LooseCountSchema,
      cache_creation_input_tokens: LooseCountSchema,
      cache_creation: z.optional(z.object({ ephemeral_1h_input_tokens: LooseCountSchema })),
    }),
  }),
});

export const claudeLogs: SessionLogs = {
  folders: (env) => [
    join(env.CLAUDE_CONFIG_DIR || join(homeDirectory(env), '.claude'), 'projects'),
  ],
  marks: ['"usage"'],
  reader: () => (line) => {
    const { data } = z.safeParse(ResponseSchema, line);

    if (!data) return [];

    const { id, model, usage } = data.message;

    return [
      {
        id,
        session: data.sessionId,
        cwd: data.cwd,
        at: Date.parse(data.timestamp),
        provider: 'claude-code',
        model,
        usage: {
          input: usage.input_tokens,
          output: usage.output_tokens,
          cacheRead: usage.cache_read_input_tokens,
          cacheWrite: usage.cache_creation_input_tokens,
          cacheWrite1h: usage.cache_creation?.ephemeral_1h_input_tokens ?? 0,
        },
      },
    ];
  },
};
