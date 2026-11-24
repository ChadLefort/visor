import * as z from 'zod/mini';

/** Environment variables that turn error reports off, whatever Settings says. */
export const REPORTING_OFF_VARIABLES = ['DO_NOT_TRACK', 'DISABLE_ERROR_REPORTING'] as const;

/**
 * Whether this Visor can send error reports, and whether it does. The server decides from the
 * saved setting and its environment; clients only show it, and start Sentry from `on`.
 */
export const ErrorReportsStatusSchema = z.discriminatedUnion('state', [
  /** This build has no Sentry address, so there's nothing to turn on. */
  z.object({ state: z.literal('unavailable') }),
  /** One of the variables is set in the environment Visor runs in. */
  z.object({ state: z.literal('blocked'), variable: z.enum(REPORTING_OFF_VARIABLES) }),
  z.object({ state: z.literal('off') }),
  z.object({
    state: z.literal('on'),
    release: z.string(),
    environment: z.string(),
    /** Where each client sends its reports; one this build has no address for is left out. */
    dsn: z.object({ web: z.optional(z.string()), ios: z.optional(z.string()) }),
  }),
]);

export type ErrorReportsStatus = z.infer<typeof ErrorReportsStatusSchema>;
