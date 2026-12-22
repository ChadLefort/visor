import * as z from 'zod/mini';

import { RequestError } from '../responses';
import { isWebOrigin, WebUrlSchema } from '../wire';
import {
  EXTENSION_LINK_PATH,
  ExtensionOriginSchema,
  ExtensionPickSchema,
} from './browser-extension';

export const CONTROL_LEASE_MS = 15_000;
export const CONTROL_POLL_MS = 5000;
export const CONTROL_COMMAND_MS = 9000;
export const MAX_CONTROL_GRANTS = 20;
export const MAX_CONTROL_IMAGE = 2_000_000;

export const ExtensionControlFailureSchema = z.strictObject({ code: z.literal('controlRefused') });

export class ExtensionControlRefusedError extends RequestError {
  constructor(message: string) {
    super('unavailable', message);
  }
}

export const CONTROL_RESULT_BYTES = 2_200_000;
const key = z.string().check(z.minLength(1), z.maxLength(200));
const node = z.string().check(z.minLength(1), z.maxLength(100));
export const CONTROL_TEXT_LIMIT = 100_000;

const boundedText = z.string().check(z.maxLength(CONTROL_TEXT_LIMIT));

const pageUrl = WebUrlSchema.check(z.maxLength(8192));

export const EXTENSION_CONTROL_ACTIONS = {
  snapshot: z.strictObject({ type: z.literal('snapshot') }),
  screenshot: z.strictObject({ type: z.literal('screenshot') }),
  click: z.strictObject({ type: z.literal('click'), node }),
  fill: z.strictObject({
    type: z.literal('fill'),
    node,
    text: z.string().check(z.maxLength(4096)),
  }),
  scroll: z.strictObject({
    type: z.literal('scroll'),
    x: z.number().check(z.int(), z.minimum(-10_000), z.maximum(10_000)),
    y: z.number().check(z.int(), z.minimum(-10_000), z.maximum(10_000)),
  }),
  navigate: z.strictObject({ type: z.literal('navigate'), url: pageUrl }),
  submit: z.strictObject({ type: z.literal('submit'), node }),
} as const;

export const ExtensionControlActionSchema = z.discriminatedUnion('type', [
  EXTENSION_CONTROL_ACTIONS.snapshot,
  EXTENSION_CONTROL_ACTIONS.screenshot,
  EXTENSION_CONTROL_ACTIONS.click,
  EXTENSION_CONTROL_ACTIONS.fill,
  EXTENSION_CONTROL_ACTIONS.scroll,
  EXTENSION_CONTROL_ACTIONS.navigate,
  EXTENSION_CONTROL_ACTIONS.submit,
]);

export type ExtensionControlAction = z.infer<typeof ExtensionControlActionSchema>;

export const ExtensionControlPageSchema = z.strictObject({
  sourceOrigin: z.string().check(z.maxLength(2048), z.refine(isWebOrigin)),
  title: ExtensionPickSchema.shape.title,
});

export const ExtensionControlGrantSchema = z.strictObject({
  origin: ExtensionOriginSchema,
  key,
  approve: z.literal(true),
  page: z.optional(ExtensionControlPageSchema),
});

export const ExtensionControlGrantIdSchema = z.strictObject({ grantId: z.uuid() });

/** A poll with `renew` only extends the lease, so it can run while a command is in flight. */
export const ExtensionControlPollRequestSchema = z.strictObject({
  grantId: z.uuid(),
  renew: z.optional(z.literal(true)),
});

export const ExtensionControlGrantedSchema = z.strictObject({
  grantId: z.uuid(),
  expiresAt: z.number().check(z.int(), z.minimum(0)),
});

export const ExtensionControlCommandSchema = z.strictObject({
  id: z.uuid(),
  grantId: z.uuid(),
  expiresAt: z.number().check(z.int(), z.minimum(0)),
  action: ExtensionControlActionSchema,
});

export type ExtensionControlCommand = z.infer<typeof ExtensionControlCommandSchema>;

export const ExtensionControlPollSchema = z.strictObject({
  expiresAt: z.number().check(z.int(), z.minimum(0)),
  command: z.nullable(ExtensionControlCommandSchema),
});

export const EXTENSION_CONTROL_REFUSALS = [
  'refused',
  'stale',
  'changed',
  'disabled',
  'hidden',
  'not-clickable',
  'not-field',
  'secret',
  'no-form',
] as const;

export type ExtensionControlRefusal = (typeof EXTENSION_CONTROL_REFUSALS)[number];

const ExtensionControlFailureCodeSchema = z.enum([...EXTENSION_CONTROL_REFUSALS, 'uncertain']);

export type ExtensionControlFailure = z.infer<typeof ExtensionControlFailureCodeSchema>;

export const ExtensionControlOutputSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('text'), text: boundedText }),
  z.strictObject({
    type: z.literal('image'),
    mimeType: z.literal('image/png'),
    data: z.string().check(
      z.minLength(32),
      z.maxLength(MAX_CONTROL_IMAGE),
      z.startsWith('iVBORw0KGgo'),
      z.regex(/^[A-Za-z0-9+/]*={0,2}$/),
      z.refine((value) => value.length % 4 === 0),
    ),
  }),
  z.strictObject({
    type: z.literal('error'),
    code: ExtensionControlFailureCodeSchema,
  }),
]);

export type ExtensionControlOutput = z.infer<typeof ExtensionControlOutputSchema>;

export const ExtensionControlResultSchema = z.strictObject({
  grantId: z.uuid(),
  id: z.uuid(),
  output: ExtensionControlOutputSchema,
});

export const ExtensionControlLookupSchema = z.strictObject({ key });

const ExtensionControlTabSchema = z.strictObject({
  grantId: z.uuid(),
  page: z.optional(ExtensionControlPageSchema),
});

export const ExtensionControlListSchema = z.strictObject({
  grants: z.array(ExtensionControlTabSchema).check(z.maxLength(MAX_CONTROL_GRANTS)),
});

export type ExtensionControlTab = z.infer<typeof ExtensionControlTabSchema>;

export const ExtensionControlExecuteSchema = z.strictObject({
  grantId: z.uuid(),
  key,
  action: ExtensionControlActionSchema,
});

export const LINK_EXTENSION_CONTROL_LIST = `${EXTENSION_LINK_PATH}/control-list` as const;
export const LINK_EXTENSION_CONTROL_EXECUTE = `${EXTENSION_LINK_PATH}/control-execute` as const;
