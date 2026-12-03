import * as z from 'zod/mini';

export const ConnectionSchema = z.object({
  state: z.enum(['on', 'off', 'error']),
  text: z.string(),
});

export type Connection = z.infer<typeof ConnectionSchema>;

export const NOT_SET_UP: Connection = { state: 'off', text: 'Not set up' };

export const connected = (text: string): Connection => ({ state: 'on', text });

export const failing = (text: string): Connection => ({ state: 'error', text });
