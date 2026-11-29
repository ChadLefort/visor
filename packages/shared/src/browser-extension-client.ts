import type * as z from 'zod/mini';

import {
  EXTENSION_CAPTURE_BYTES,
  EXTENSION_CLIENT_STATUS,
  EXTENSION_SETTINGS,
  ExtensionAcknowledgedSchema,
  ExtensionCapabilitySchema,
  ExtensionCaptureSchema,
  ExtensionConversationsSchema,
  ExtensionDeliveredSchema,
  ExtensionDeliveryFailureSchema,
  ExtensionDestinationSchema,
  ExtensionEmptySchema,
  ExtensionInstanceListSchema,
  ExtensionRedeemSchema,
  ExtensionRevokedSchema,
} from './browser-extension';
import {
  CONTROL_RESULT_BYTES,
  ExtensionControlGrantedSchema,
  ExtensionControlGrantIdSchema,
  ExtensionControlGrantSchema,
  ExtensionControlPollRequestSchema,
  ExtensionControlPollSchema,
  ExtensionControlResultSchema,
} from './browser-extension-control';

export const EXTENSION_CLIENT_PATH = '/api/browser-extension/client';

const genericFailure = 'Visor could not complete the request. Check the desktop app and try again.';

const discoveryFailure =
  'Visor could not load conversations from the selected instance. Check its connection in Visor Settings and try again.';

const captureFailure =
  'Visor could not accept the capture. Open the conversation in the desktop app and try again.';

const operation = <N extends string, S extends z.core.$ZodType, R extends z.core.$ZodType>(
  name: N,
  request: S,
  response: R,
  limit: number,
  options: {
    failure?: string;
    invalid?: string;
    delivery?: boolean;
  } = {},
) => ({
  path: `${EXTENSION_CLIENT_PATH}/${name}` as const,
  suffix: `/${name}` as const,
  request,
  response,
  limit,
  errors: {
    [EXTENSION_CLIENT_STATUS.invalid]: options.invalid ?? genericFailure,
    [EXTENSION_CLIENT_STATUS.stale]: options.failure ?? genericFailure,
    [EXTENSION_CLIENT_STATUS.unavailable]: options.failure ?? genericFailure,
    [EXTENSION_CLIENT_STATUS.busy]: 'Visor is busy. Wait a moment and try again.',
    [EXTENSION_CLIENT_STATUS.unpaired]: `Visor access expired or was revoked. Generate a new connection code in ${EXTENSION_SETTINGS}.`,
    [EXTENSION_CLIENT_STATUS.forbidden]: `Visor access expired or was revoked. Generate a new connection code in ${EXTENSION_SETTINGS}.`,
  } as Record<number, string>,
  failure: genericFailure,
  deliveryErrors: options.delivery ? ExtensionDeliveryFailureSchema : undefined,
});

export const EXTENSION_CLIENT_OPERATIONS = {
  redeem: operation('redeem', ExtensionRedeemSchema, ExtensionCapabilitySchema, 16_384, {
    invalid: `The connection code is invalid, expired or already used. Generate a new one in ${EXTENSION_SETTINGS}.`,
  }),
  instances: operation('instances', ExtensionEmptySchema, ExtensionInstanceListSchema, 256),
  conversations: operation(
    'conversations',
    ExtensionDestinationSchema,
    ExtensionConversationsSchema,
    4096,
    { failure: discoveryFailure },
  ),
  captures: operation(
    'captures',
    ExtensionCaptureSchema,
    ExtensionDeliveredSchema,
    EXTENSION_CAPTURE_BYTES,
    { failure: captureFailure, delivery: true },
  ),
  disconnect: operation('disconnect', ExtensionEmptySchema, ExtensionRevokedSchema, 256),
  'control-grant': operation(
    'control-grant',
    ExtensionControlGrantSchema,
    ExtensionControlGrantedSchema,
    4096,
  ),
  'control-poll': operation(
    'control-poll',
    ExtensionControlPollRequestSchema,
    ExtensionControlPollSchema,
    256,
  ),
  'control-result': operation(
    'control-result',
    ExtensionControlResultSchema,
    ExtensionAcknowledgedSchema,
    CONTROL_RESULT_BYTES,
  ),
  'control-revoke': operation(
    'control-revoke',
    ExtensionControlGrantIdSchema,
    ExtensionRevokedSchema,
    256,
  ),
} as const;

export type ExtensionClientOperation = keyof typeof EXTENSION_CLIENT_OPERATIONS;

export type ExtensionClientRequest<O extends ExtensionClientOperation> = z.input<
  (typeof EXTENSION_CLIENT_OPERATIONS)[O]['request']
>;

export type ExtensionClientResponse<O extends ExtensionClientOperation> = z.output<
  (typeof EXTENSION_CLIENT_OPERATIONS)[O]['response']
>;

export const isExtensionClientOperation = (value: string): value is ExtensionClientOperation =>
  Object.hasOwn(EXTENSION_CLIENT_OPERATIONS, value);
