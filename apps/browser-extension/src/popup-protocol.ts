import {
  EXTENSION_LIMITS,
  ExtensionConversationSchema,
  ExtensionConversationsSchema,
  ExtensionInstancesSchema,
  ExtensionOriginSchema,
} from '@visor/shared/browser/browser-extension';
import * as z from 'zod/mini';

import {
  BindingSchema,
  ControlStateSchema,
  MessageSchema,
  PairingDraftSchema,
  PairingSchema,
  TabIdSchema,
} from './protocol';

const tabId = TabIdSchema;

const origin = ExtensionOriginSchema;

const code = PairingDraftSchema.shape.code;

const ConnectionStateSchema = z.strictObject({
  control: ControlStateSchema,
  binding: z.nullable(BindingSchema),
  picking: z.boolean(),
  error: z.nullable(MessageSchema),
});

const DiscoveredConversationSchema = z.strictObject({
  origin,
  ...ExtensionConversationSchema.shape,
});

export const PopupFailureSchema = z.strictObject({ ok: z.literal(false), error: MessageSchema });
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
  success: response,
  response: z.union([response, PopupFailureSchema]),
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

export type PopupSuccess<N extends PopupAction> = z.output<(typeof POPUP_OPERATIONS)[N]['success']>;

export type ConnectionState = z.infer<typeof ConnectionStateSchema>;

export type DiscoveredConversation = z.infer<typeof DiscoveredConversationSchema>;

export type PopupResponse = z.infer<typeof PopupResponseSchema>;
