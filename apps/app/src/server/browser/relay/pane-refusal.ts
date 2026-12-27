import * as z from 'zod/mini';

const PANE_PAGE_REFUSALS = [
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
  'input-type',
  'value-format',
  'file',
  'dropdown',
  'not-dropdown',
  'no-option',
  'moved-on',
  'no-focus',
  'covered',
  'unseen',
  'moving',
] as const;

const PANE_RELAY_REFUSALS = [
  'address',
  'stale',
  'missing',
  'several',
  'selector',
  'too-large',
] as const;

export const PanePageRefusalSchema = z.enum(PANE_PAGE_REFUSALS);

export const PaneRefusalSchema = z.discriminatedUnion('code', [
  z.object({ code: z.enum(['off', 'pane-missing', 'not-found', 'failed']) }),
  z.object({
    code: z.literal('refused'),
    reason: z.enum([...PANE_PAGE_REFUSALS, ...PANE_RELAY_REFUSALS]),
  }),
]);

export type PanePageRefusal = (typeof PANE_PAGE_REFUSALS)[number];

export type PaneRefusal = z.output<typeof PaneRefusalSchema>;

export const PANE_REFUSAL_STATUS = {
  off: 403,
  'pane-missing': 409,
  'not-found': 404,
  refused: 422,
  failed: 502,
} as const satisfies Record<PaneRefusal['code'], number>;
