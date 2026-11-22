import * as z from 'zod/mini';

/** A navigation to this address under the app's origin is how the backend tells which view a target is. */
export const PANE_CHECK_PATH = '/api/pane-check';

export const PANE_CHECK_WAIT_MS = 3000;

/** How long the backend keeps a nonce the host reported, for a check that hasn't started waiting yet. */
export const PANE_SEEN_KEEP_MS = 10_000;

export const PaneNonceSchema = z.string().check(z.regex(/^[0-9a-f]{32}$/));

export const PaneSeenSchema = z.object({
  nonce: PaneNonceSchema,
  view: z.int().check(z.gte(0)),
  partition: z.nullable(z.string().check(z.maxLength(200))),
});

export type PaneSeen = z.output<typeof PaneSeenSchema>;
