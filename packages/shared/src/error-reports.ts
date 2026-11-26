import * as z from 'zod/mini';

export const REPORTING_OFF_VARIABLES = ['DO_NOT_TRACK', 'DISABLE_ERROR_REPORTING'] as const;

export const ErrorReportsStatusSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('unavailable') }),
  z.object({ state: z.literal('blocked'), variable: z.enum(REPORTING_OFF_VARIABLES) }),
  z.object({ state: z.literal('off') }),
  z.object({
    state: z.literal('on'),
    release: z.string(),
    environment: z.string(),
    dsn: z.object({ web: z.optional(z.string()), ios: z.optional(z.string()) }),
  }),
]);

export type ErrorReportsStatus = z.infer<typeof ErrorReportsStatusSchema>;
