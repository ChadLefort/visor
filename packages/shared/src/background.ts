import * as z from 'zod/mini';

/** Whether this Mac's backend can start at login, which only the Mac app's backend can, and does. */
export const BackgroundStatusSchema = z.object({ available: z.boolean(), enabled: z.boolean() });

export type BackgroundStatus = z.infer<typeof BackgroundStatusSchema>;

export const BackgroundInputSchema = z.object({ enabled: z.boolean() });
