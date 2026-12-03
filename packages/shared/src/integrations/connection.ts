import * as z from 'zod/mini';

export const ConnectionSchema = z.object({
  state: z.enum(['on', 'off', 'error']),
  text: z.string(),
});

export type Connection = z.infer<typeof ConnectionSchema>;
