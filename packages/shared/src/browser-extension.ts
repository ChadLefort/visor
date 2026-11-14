import * as z from 'zod/mini';

import { BrowserPickSchema, MAX_PICK_HTML, PickedElementSchema } from './browser-pick';
import { instanceOrigin, InstanceSchema, MAX_INSTANCES } from './instances';
import { WorkflowControlError } from './responses';
import { webUrl } from './wire';

export const MAX_EXTENSION_IMAGE = 16_000_000;

export const EXTENSION_LIMITS = {
  pairings: 20,
  conversations: 500,
  title: 300,
  receivers: 8,
  receiverName: 80,
  pendingCaptures: 4,
} as const;

export const EXTENSION_RECEIVER_POLICY = {
  pollMs: 2_000,
  leaseMs: 8_000,
  receiptMs: 5 * 60_000,
  receipts: 128,
} as const;

export const EXTENSION_PICKER_MS = 20_000;

/** What a pick may carry: the page's picker trims to these, and the schema below checks them. */
export const EXTENSION_PICK_LIMITS = {
  url: 8192,
  dimension: 16_384,
  selector: 2000,
  text: 200,
  styles: 32,
  styleName: 64,
  styleValue: 256,
} as const;

/** The most a Visor answer to the extension may hold. */
export const EXTENSION_RESPONSE_BYTES = 1_048_576;

/** How long the extension waits for Visor to answer a request. */
export const EXTENSION_REQUEST_MS = 15_000;

/** Where in Visor the owner pairs and revokes the extension. */
export const EXTENSION_SETTINGS = 'Visor Settings › Browser extension';

const label = z.string().check(z.maxLength(EXTENSION_LIMITS.title));
const key = z.string().check(z.minLength(1), z.maxLength(200));
const dimension = z.number().check(z.minimum(1), z.maximum(EXTENSION_PICK_LIMITS.dimension));

export const ExtensionConversationSchema = z.object({ key, title: label });

export const ExtensionOriginSchema = z.string().check(
  z.maxLength(2048),
  z.refine((value) => {
    if (!instanceOrigin(value)) return false;

    const url = new URL(value);

    const loopback =
      url.hostname === 'localhost' ||
      url.hostname === '[::1]' ||
      /^127(?:\.\d{1,3}){3}$/.test(url.hostname);

    return !url.hostname.includes('*') && (url.protocol === 'https:' || loopback);
  }),
);

export const ExtensionInstanceSchema = z.strictObject({
  ...InstanceSchema.shape,
  url: ExtensionOriginSchema,
  availability: z.enum(['available', 'unavailable', 'unknown']),
});

export const ExtensionInstancesSchema = z
  .array(ExtensionInstanceSchema)
  .check(z.maxLength(MAX_INSTANCES + 1));

export type ExtensionInstance = z.infer<typeof ExtensionInstanceSchema>;

export const capturePageUrl = (value: string) => {
  const url = webUrl(value);

  if (!url) throw new Error('Choose an HTTP or HTTPS page without URL credentials.');

  url.search = '';
  url.hash = '';

  return url.href;
};

/** The origin of the page `value` names, once `capturePageUrl` accepts it. */
export const captureOrigin = (value: string) => new URL(capturePageUrl(value)).origin;

export const ExtensionPickSchema = z
  .extend(BrowserPickSchema, {
    url: z.string().check(
      z.maxLength(EXTENSION_PICK_LIMITS.url),
      z.refine((value) => {
        try {
          return capturePageUrl(value) === value;
        } catch {
          return false;
        }
      }),
    ),
    title: label,
    image: z
      .string()
      .check(
        z.minLength(16),
        z.maxLength(MAX_EXTENSION_IMAGE),
        z.startsWith('iVBORw0KGgo'),
        z.regex(/^[A-Za-z0-9+/]*={0,2}$/),
      ),
    size: z.object({ width: dimension, height: dimension }),
    element: z.optional(
      z.extend(PickedElementSchema, {
        selector: z.string().check(z.maxLength(EXTENSION_PICK_LIMITS.selector)),
        html: z.string().check(z.maxLength(MAX_PICK_HTML)),
        text: z.string().check(z.maxLength(EXTENSION_PICK_LIMITS.text)),
        styles: z
          .record(
            z.string().check(z.maxLength(EXTENSION_PICK_LIMITS.styleName)),
            z.string().check(z.maxLength(EXTENSION_PICK_LIMITS.styleValue)),
          )
          .check(z.refine((styles) => Object.keys(styles).length <= EXTENSION_PICK_LIMITS.styles)),
        source: z.optional(z.never()),
      }),
    ),
  })
  .check(z.refine((pick) => (pick.kind === 'element') === Boolean(pick.element)));

export const ExtensionClientOriginSchema = z
  .string()
  .check(z.regex(/^chrome-extension:\/\/[a-p]{32}$(?![\s\S])/));

/** A pairing claim or token: 32 random bytes in base64url. */
export const EXTENSION_SECRET = /^[A-Za-z0-9_-]{43}$(?![\s\S])/;

const secret = z.string().check(z.regex(EXTENSION_SECRET));

const ExtensionCodeSchema = z.strictObject({
  version: z.literal(1),
  origin: ExtensionOriginSchema,
  claim: secret,
});

export const encodeExtensionCode = (value: { origin: string; claim: string }) =>
  `visor-extension:${btoa(JSON.stringify(ExtensionCodeSchema.parse({ version: 1, ...value })))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')}`;

export const decodeExtensionCode = (code: string) => {
  if (code.length > 8192 || !/^visor-extension:[A-Za-z0-9_-]+$(?![\s\S])/.test(code))
    throw new Error('Paste a valid connection code from Visor.');

  const { origin, claim } = ExtensionCodeSchema.parse(
    JSON.parse(
      atob(code.slice('visor-extension:'.length).replaceAll('-', '+').replaceAll('_', '/')),
    ),
  );

  return { origin, claim };
};

export const ExtensionEmptySchema = z.strictObject({});
export const ExtensionPairingCreateSchema = z.strictObject({ approve: z.literal(true) });

export const ExtensionRedeemSchema = z.strictObject({
  code: z.string().check(z.minLength(1), z.maxLength(8192)),
});

export const ExtensionCapabilitySchema = z.strictObject({
  id: z.uuid(),
  token: secret,
  origin: ExtensionOriginSchema,
});

export const ExtensionInstanceListSchema = z.strictObject({ instances: ExtensionInstancesSchema });
export const ExtensionDestinationSchema = z.strictObject({ origin: ExtensionOriginSchema });

export const ExtensionReceiverSchema = z.strictObject({
  id: z.uuid(),
  name: z.string().check(z.minLength(1), z.maxLength(EXTENSION_LIMITS.receiverName)),
});

export const ExtensionConversationsSchema = z.strictObject({
  conversations: z
    .array(ExtensionConversationSchema)
    .check(z.maxLength(EXTENSION_LIMITS.conversations)),
  receivers: z.array(ExtensionReceiverSchema).check(z.maxLength(EXTENSION_LIMITS.receivers)),
});

export const ExtensionDeliverySchema = z.strictObject({
  id: z.uuid(),
  key,
  receiverId: z.uuid(),
  pick: ExtensionPickSchema,
});

export const ExtensionCaptureSchema = z.extend(ExtensionDeliverySchema, {
  origin: ExtensionOriginSchema,
});

export const ExtensionDeliveredSchema = z.strictObject({
  id: z.uuid(),
  delivered: z.literal(true),
});

export const EXTENSION_DELIVERY_ERRORS = {
  full: 'The draft is full. Remove a capture in Visor before trying again.',
  receiverMissing: 'Open the selected Visor desktop window before capturing.',
  receiverExpired: 'Open the selected Visor desktop window again.',
  receiverClosed: 'The selected Visor desktop window closed.',
  timeout: 'The Visor desktop did not acknowledge the capture. Open it and retry.',
} as const;

export const EXTENSION_CLIENT_STATUS = {
  invalid: 400,
  unpaired: 401,
  forbidden: 403,
  stale: 409,
  busy: 429,
  unavailable: 503,
} as const;

// Only the fixed messages pass, so a failure never relays another instance's text.
export const ExtensionDeliveryFailureSchema = z.pipe(
  z.pipe(
    z.strictObject({ status: z.number(), error: z.string() }),
    z.transform(({ status, error }) => ({
      status,
      code: Object.entries(EXTENSION_DELIVERY_ERRORS).find(([, text]) => text === error)?.[0],
    })),
  ),
  z.discriminatedUnion('status', [
    z.strictObject({ status: z.literal(EXTENSION_CLIENT_STATUS.stale), code: z.literal('full') }),
    z.strictObject({
      status: z.literal(EXTENSION_CLIENT_STATUS.unavailable),
      code: z.enum(['receiverMissing', 'receiverExpired', 'receiverClosed', 'timeout']),
    }),
  ]),
);

export class ExtensionDeliveryError extends WorkflowControlError {
  constructor(readonly deliveryCode: keyof typeof EXTENSION_DELIVERY_ERRORS) {
    super(
      deliveryCode === 'full' ? 'stale' : 'unavailable',
      EXTENSION_DELIVERY_ERRORS[deliveryCode],
    );
  }
}

export const ExtensionReceiverPollSchema = z.strictObject({ receiverId: z.uuid() });

export const ExtensionInboxSchema = z.strictObject({
  captures: z.array(ExtensionDeliverySchema).check(z.maxLength(EXTENSION_LIMITS.pendingCaptures)),
});

export const ExtensionAckSchema = z.strictObject({
  receiverId: z.uuid(),
  id: z.uuid(),
  error: z.optional(z.enum(['full', 'invalid', 'closed', 'busy'])),
});

export const ExtensionAcknowledgedSchema = z.strictObject({ acknowledged: z.literal(true) });
export const ExtensionRevokedSchema = z.strictObject({ revoked: z.literal(true) });

export type ExtensionDelivery = z.infer<typeof ExtensionDeliverySchema>;

export type ExtensionCapture = z.infer<typeof ExtensionCaptureSchema>;

export type ExtensionAck = z.infer<typeof ExtensionAckSchema>;

export type ExtensionReceiver = z.infer<typeof ExtensionReceiverSchema>;

export const EXTENSION_CAPTURE_BYTES = MAX_EXTENSION_IMAGE + 65536;
export const EXTENSION_LINK_PATH = '/api/link/browser-extension';
export const LINK_EXTENSION_CONVERSATIONS = `${EXTENSION_LINK_PATH}/conversations` as const;
export const LINK_EXTENSION_CAPTURE = `${EXTENSION_LINK_PATH}/capture` as const;
export const LINK_EXTENSION_AUTHORIZE = `${EXTENSION_LINK_PATH}/authorize` as const;

export const ExtensionRelaySchema = z.strictObject({
  authorization: z.uuid(),
  capture: ExtensionDeliverySchema,
});

export const ExtensionRelayAuthorizationSchema = z.strictObject({ authorization: z.uuid() });
export const ExtensionRelayAuthorizedSchema = z.strictObject({ authorized: z.boolean() });
