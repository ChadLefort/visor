import * as z from 'zod/mini';

export const ConnectionSchema = z.object({
  state: z.enum(['on', 'connecting', 'off', 'error']),
  text: z.string(),
  account: z.optional(z.string()),
});

export const CONNECTING_POLL_MS = 2000;

export type Connection = z.infer<typeof ConnectionSchema>;
