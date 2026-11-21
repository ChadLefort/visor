import * as z from 'zod/mini';

const rexId = (kind: string) =>
  z.string().check(z.regex(new RegExp(`^${kind}:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`)));

/** A Rex session's id, like `session:01a1ec0c-a017-79a4-8ae3-acc10c647e6a`. */
export const RexSessionIdSchema = rexId('session');

/** A Rex block's id, like `block:01a1fa04-c956-7f23-b7e7-0c10b13e4b0c`. */
export const RexBlockIdSchema = rexId('block');

const RexTerminalSchema = z.object({
  id: RexBlockIdSchema,
  label: z.string(),
  /** In a window, rather than detached and running out of sight. */
  placed: z.boolean(),
});

/** The Rex sessions on Visor's own machine, and their terminals. */
export const RexSessionsSchema = z.object({
  /** Whether a Rex server answered at all. */
  available: z.boolean(),
  sessions: z.array(
    z.object({ id: RexSessionIdSchema, label: z.string(), terminals: z.array(RexTerminalSchema) }),
  ),
});

export type RexSessions = z.infer<typeof RexSessionsSchema>;

/**
 * What a Rex terminal's stream sends: the terminal's snapshot once, then the program's bytes, both
 * base64, its size as it changes, and its program's exit.
 */
export const REX_EVENTS = {
  snapshot: 'snapshot',
  data: 'data',
  resize: 'resize',
  exit: 'exit',
} as const;
