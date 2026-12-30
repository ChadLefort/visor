import * as z from 'zod/mini';

export const BackgroundStatusSchema = z.object({
  available: z.boolean(),
  enabled: z.boolean(),
});

export type BackgroundStatus = z.infer<typeof BackgroundStatusSchema>;

export const BackgroundInputSchema = z.object({ enabled: z.boolean() });
