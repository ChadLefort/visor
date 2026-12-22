import {
  EXTENSION_CAPTURE_BYTES,
  EXTENSION_LINK_PATH,
  EXTENSION_RESPONSE_BYTES,
  ExtensionConversationsSchema,
  ExtensionDeliveredSchema,
  ExtensionDeliveryFailureSchema,
  ExtensionEmptySchema,
  ExtensionRelayAuthorizationSchema,
  ExtensionRelayAuthorizedSchema,
  ExtensionRelaySchema,
  LINK_EXTENSION_AUTHORIZE,
  LINK_EXTENSION_CAPTURE,
  LINK_EXTENSION_CONVERSATIONS,
} from '@visor/shared/browser/browser-extension';
import {
  CONTROL_RESULT_BYTES,
  ExtensionControlExecuteSchema,
  ExtensionControlFailureSchema,
  ExtensionControlListSchema,
  ExtensionControlLookupSchema,
  ExtensionControlOutputSchema,
  LINK_EXTENSION_CONTROL_EXECUTE,
  LINK_EXTENSION_CONTROL_LIST,
} from '@visor/shared/browser/browser-extension-control';
import type * as z from 'zod/mini';

const operation = <S extends z.core.$ZodType<object>, R extends z.core.$ZodType>(
  path: string,
  request: S,
  response: R,
  limit: number,
  options: { responseLimit?: number; refusal?: boolean; delivery?: boolean } = {},
) => ({
  suffix: path.slice(EXTENSION_LINK_PATH.length),
  request,
  response,
  limit,
  responseLimit: options.responseLimit ?? EXTENSION_RESPONSE_BYTES,
  refusal: options.refusal ? ExtensionControlFailureSchema : undefined,
  deliveryErrors: options.delivery ? ExtensionDeliveryFailureSchema : undefined,
});

export const EXTENSION_LINK_OPERATIONS = {
  [LINK_EXTENSION_CONVERSATIONS]: operation(
    LINK_EXTENSION_CONVERSATIONS,
    ExtensionEmptySchema,
    ExtensionConversationsSchema,
    256,
  ),
  [LINK_EXTENSION_CAPTURE]: operation(
    LINK_EXTENSION_CAPTURE,
    ExtensionRelaySchema,
    ExtensionDeliveredSchema,
    EXTENSION_CAPTURE_BYTES,
    { delivery: true },
  ),
  [LINK_EXTENSION_AUTHORIZE]: operation(
    LINK_EXTENSION_AUTHORIZE,
    ExtensionRelayAuthorizationSchema,
    ExtensionRelayAuthorizedSchema,
    256,
  ),
  [LINK_EXTENSION_CONTROL_LIST]: operation(
    LINK_EXTENSION_CONTROL_LIST,
    ExtensionControlLookupSchema,
    ExtensionControlListSchema,
    1024,
    { refusal: true },
  ),
  [LINK_EXTENSION_CONTROL_EXECUTE]: operation(
    LINK_EXTENSION_CONTROL_EXECUTE,
    ExtensionControlExecuteSchema,
    ExtensionControlOutputSchema,
    65_536,
    { responseLimit: CONTROL_RESULT_BYTES, refusal: true },
  ),
} as const;

export type ExtensionLinkedOperation = keyof typeof EXTENSION_LINK_OPERATIONS;

export type ExtensionLinkedRequest<O extends ExtensionLinkedOperation> = z.input<
  (typeof EXTENSION_LINK_OPERATIONS)[O]['request']
>;

export type ExtensionLinkedResponse<O extends ExtensionLinkedOperation> = z.output<
  (typeof EXTENSION_LINK_OPERATIONS)[O]['response']
>;
