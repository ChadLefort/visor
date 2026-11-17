import {
  EXTENSION_LIMITS,
  ExtensionConversationSchema,
  ExtensionConversationsSchema,
  ExtensionInstancesSchema,
  ExtensionOriginSchema,
  ExtensionPickSchema,
} from '@visor/shared/browser-extension';
import * as z from 'zod/mini';

// Errors and names the popup shows, cut to a title's length.
const message = z.string().check(z.maxLength(EXTENSION_LIMITS.title));

/** A conversation's title as the popup and badge show it. */
export const conversationTitle = (title: string | undefined) => title || 'Untitled conversation';

const tabId = z.number().check(z.int(), z.minimum(0));

const origin = ExtensionOriginSchema;

export const BindingSchema = z.strictObject({
  tabId,
  sourceOrigin: z.string().check(z.url()),
  pairingId: z.uuid(),
  receiverId: z.uuid(),
  origin,
  key: ExtensionConversationSchema.shape.key,
  title: ExtensionConversationSchema.shape.title,
});

export type Binding = z.infer<typeof BindingSchema>;

const ControlStateSchema = z.strictObject({
  enabled: z.boolean(),
  status: z.enum(['off', 'connecting', 'ready', 'working']),
  error: z.nullable(message),
});

export type ControlState = z.infer<typeof ControlStateSchema>;

const ConnectionStateSchema = z.strictObject({
  control: ControlStateSchema,
  binding: z.nullable(BindingSchema),
  picking: z.boolean(),
  error: z.nullable(message),
});

const DiscoveredConversationSchema = z.strictObject({
  origin,
  ...ExtensionConversationSchema.shape,
});

export const PairingSchema = z.strictObject({
  id: z.uuid(),
  origin,
  name: message,
});

const code = z.string().check(z.maxLength(8192));

/** The connection code the popup is typing, and why the worker's last try with it failed. */
export const PairingDraftSchema = z.strictObject({ code, error: z.nullable(message) });

export type PairingDraft = z.infer<typeof PairingDraftSchema>;

const failure = z.strictObject({ ok: z.literal(false), error: message });
const paired = z.strictObject({ ok: z.literal(true), pairing: z.nullable(PairingSchema) });

const draft = z.strictObject({
  ok: z.literal(true),
  draft: z.nullable(PairingDraftSchema),
  connecting: z.boolean(),
});

const state = z.strictObject({ ok: z.literal(true), state: ConnectionStateSchema });

const command = <N extends string, S extends z.core.$ZodShape, R extends z.core.$ZodType>(
  name: N,
  fields: S,
  response: R,
) => ({
  request: z.strictObject({ action: z.literal(name), ...fields }),
  response: z.union([response, failure]),
});

export const POPUP_OPERATIONS = {
  pair: command('pair', { code: code.check(z.minLength(1)) }, paired),
  'pair-status': command('pair-status', {}, paired),
  'pair-draft': command('pair-draft', {}, draft),
  'save-draft': command('save-draft', { code }, draft),
  forget: command('forget', {}, paired),
  instances: command(
    'instances',
    {},
    z.strictObject({ ok: z.literal(true), instances: ExtensionInstancesSchema }),
  ),
  status: command('status', { tabId }, state),
  discover: command(
    'discover',
    { origin },
    z.strictObject({
      ok: z.literal(true),
      conversations: z
        .array(DiscoveredConversationSchema)
        .check(z.maxLength(EXTENSION_LIMITS.conversations)),
      receivers: ExtensionConversationsSchema.shape.receivers,
    }),
  ),
  connect: command(
    'connect',
    { tabId, origin, key: ExtensionConversationSchema.shape.key, receiverId: z.uuid() },
    state,
  ),
  disconnect: command('disconnect', { tabId }, state),
  'set-control': command('set-control', { tabId, enabled: z.boolean() }, state),
  capture: command('capture', { tabId }, state),
  pick: command('pick', { tabId }, state),
} as const;

export const PopupRequestSchema = z.union(
  Object.values(POPUP_OPERATIONS).map((operation) => operation.request),
);

export const PopupResponseSchema = z.union(
  Object.values(POPUP_OPERATIONS).map((operation) => operation.response),
);

export type PopupRequest = z.infer<typeof PopupRequestSchema>;

export type PopupAction = keyof typeof POPUP_OPERATIONS;

export type PopupCommand<N extends PopupAction> = z.output<(typeof POPUP_OPERATIONS)[N]['request']>;

export type PopupReply<N extends keyof typeof POPUP_OPERATIONS> = z.output<
  (typeof POPUP_OPERATIONS)[N]['response']
>;

export type ConnectionState = z.infer<typeof ConnectionStateSchema>;

export type DiscoveredConversation = z.infer<typeof DiscoveredConversationSchema>;

export type PopupResponse = z.infer<typeof PopupResponseSchema>;

export const PickerResultSchema = z.strictObject({
  action: z.literal('pick-result'),
  nonce: z.uuid(),
  result: z.nullable(
    z.strictObject({
      element: z.nonoptional(ExtensionPickSchema.shape.element),
      box: z.nonoptional(ExtensionPickSchema.shape.box),
      viewport: z.strictObject({
        width: z.number(),
        height: z.number(),
        scrollX: z.number(),
        scrollY: z.number(),
      }),
    }),
  ),
});

export type PickerResult = z.infer<typeof PickerResultSchema>;
