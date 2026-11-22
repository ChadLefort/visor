import * as z from 'zod/mini';

const PANE_REFUSAL_REASONS = [
  'detached',
  'frame',
  'moved',
  'scheme',
  'not-local',
  'wrong-site',
  'disabled',
  'read-only',
  'not-field',
  'secret',
  'not-password',
  'not-plain',
  'number',
  'input-type',
  'address',
  'stale',
  'too-large',
] as const;

/** Why this computer turned an operation down; nothing in it comes from a page. */
export const PaneRefusalSchema = z.discriminatedUnion('code', [
  z.object({ code: z.enum(['off', 'pane-missing', 'not-found', 'failed']) }),
  z.object({ code: z.literal('refused'), reason: z.enum(PANE_REFUSAL_REASONS) }),
]);

/** A reason the page itself gave; server/browser/page.ts keys its messages by these. */
export type PanePageRefusal = Exclude<
  (typeof PANE_REFUSAL_REASONS)[number],
  'address' | 'stale' | 'too-large'
>;

export type PaneRefusal = z.output<typeof PaneRefusalSchema>;

export const PANE_REFUSAL_STATUS = {
  off: 403,
  'pane-missing': 409,
  'not-found': 404,
  refused: 422,
  failed: 502,
} as const satisfies Record<PaneRefusal['code'], number>;
