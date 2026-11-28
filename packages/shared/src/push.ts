import * as z from 'zod/mini';

import type { ChatOrigin } from './types';

/** A linked instance posts its notices here, to the one that leads, with its link key. */
export const PUSH_RELAY_PATH = '/api/push/relay';

/** Default stateless APNs relay for instances without their own Apple Push signing key. */
export const DEFAULT_APNS_RELAY_URL = 'https://visor.chadlefort.com';

/** Path on the APNs relay Worker that signs and forwards one notification to Apple. */
export const APNS_RELAY_PUSH_PATH = '/push';

const PushDeviceIdSchema = z.string().check(z.regex(/^[\da-f]{16}$/));

/** One browser or phone that gets notifications, named without its token or keys. */
export const PushDeviceViewSchema = z.object({
  /** Stands for the device when the owner removes it. */
  id: PushDeviceIdSchema,
  kind: z.enum(['browser', 'phone']),
  /** The push service a browser subscribed with, like `fcm.googleapis.com`. */
  service: z.optional(z.string()),
  addedAt: z.optional(z.string()),
});

export type PushDeviceView = z.infer<typeof PushDeviceViewSchema>;

export const PushDeviceRemoveSchema = z.strictObject({ id: PushDeviceIdSchema });

/** Phone notifications as Settings shows them; keys are never sent back. */
export const PushSettingsViewSchema = z.object({
  /** The VAPID key browsers subscribe with. */
  publicKey: z.string(),
  /** The browsers and phones that get this instance's notifications. */
  devices: z.array(PushDeviceViewSchema),
  /** Whether iPhone push notifications are enabled on this instance. */
  apns: z.boolean(),
  /** Whether this instance has a push relay configured for iPhone notifications. */
  apnsRelay: z.optional(z.boolean()),
  /** The linked instance that leads, which this one's notices go to. */
  forward: z.optional(z.string()),
  /** Why notifications couldn't start, or keep checking for anything new. */
  error: z.optional(z.string()),
});

export type PushSettingsView = z.infer<typeof PushSettingsViewSchema>;

export const APNS_ACTIONS = {
  approve: 'VISOR_APPROVE',
  reply: 'VISOR_REPLY',
  stop: 'VISOR_STOP',
  rexAllow: 'VISOR_REX_ALLOW',
  rexDeny: 'VISOR_REX_DENY',
  rexOption1: 'VISOR_REX_OPTION_1',
  rexOption2: 'VISOR_REX_OPTION_2',
  rexOption3: 'VISOR_REX_OPTION_3',
  rexReply: 'VISOR_REX_REPLY',
} as const;

export const APNS_CATEGORIES = {
  VISOR_APPROVAL: ['approve', 'reply', 'stop'],
  VISOR_QUESTION: ['reply'],
  VISOR_BLOCKED: ['reply', 'stop'],
  VISOR_FINISHED: ['reply'],
  VISOR_REX_APPROVAL: ['rexAllow', 'rexDeny'],
  VISOR_REX_QUESTION: ['rexReply'],
  VISOR_REX_QUESTION_2: ['rexOption1', 'rexOption2', 'rexReply'],
  VISOR_REX_QUESTION_3: ['rexOption1', 'rexOption2', 'rexOption3', 'rexReply'],
} as const satisfies Record<string, readonly (keyof typeof APNS_ACTIONS)[]>;

export type ApnsCategory = keyof typeof APNS_CATEGORIES;

export const ApnsCategorySchema = z.enum(
  Object.keys(APNS_CATEGORIES) as [ApnsCategory, ...ApnsCategory[]],
);

/** A notice as it travels: from the watcher to a phone, or from one instance to another. */
export const PushNoticeSchema = z.strictObject({
  title: z.string().check(z.maxLength(200)),
  body: z.string().check(z.maxLength(500)),
  path: z.string().check(
    z.maxLength(500),
    z.startsWith('/'),
    z.refine((path) => !path.startsWith('//')),
  ),
  tag: z.string().check(z.maxLength(200)),
  category: z.optional(ApnsCategorySchema),
  /** Names the terminal prompt the notice shows, so an answer to it can't land on a later one. */
  promptId: z.optional(z.string().check(z.regex(/^[\da-f]{16}$/))),
});

export type PushNotice = z.infer<typeof PushNoticeSchema>;

/**
 * What one open Visor page is showing, so a notice about the conversation in view isn't pushed, and
 * nothing goes to the phone while this instance's desktop app is in front.
 */
export const PushPresenceSchema = z.strictObject({
  /** A random id for one open page. */
  page: z.string().check(z.regex(/^[\w-]{8,64}$/)),
  /** The conversation it has open and in view, if any. */
  conversation: z.optional(z.string().check(z.minLength(1), z.maxLength(200))),
  /** It's the desktop app's own window, and focused. */
  desktopFocused: z.boolean(),
});

export type PushPresence = z.infer<typeof PushPresenceSchema>;

/** How often an open page says again what it shows, which the presence route tells the phone. */
export const PRESENCE_EVERY_MS = 20_000;

/** Hex as Apple hands out device, Live Activity and push-to-start tokens. */
export const ApnsTokenSchema = z.string().check(z.regex(/^(?:[\da-fA-F]{2}){32,200}$/));

const ApnsEnvironmentSchema = z.enum(['development', 'production']);

export type ApnsEnvironment = z.infer<typeof ApnsEnvironmentSchema>;

export const ApnsPushTypeSchema = z.enum(['alert', 'liveactivity']);

export type ApnsPushType = z.infer<typeof ApnsPushTypeSchema>;

/**
 * What an alert says to do, beside `aps`: the conversation, page or linked instance it opens, and
 * the terminal prompt or workflow stage its buttons answer. The phone acts on these, and on the
 * category in `aps`, only under a signature made with the key it got when it registered.
 */
export const APNS_SIGNED_KEYS = ['key', 'path', 'promptId', 'stage', 'url'] as const;

export type ApnsSignedFields = Partial<Record<(typeof APNS_SIGNED_KEYS)[number], string>> & {
  category?: string;
  /** Unix seconds after which the phone no longer acts on it. */
  exp: number;
};

/** How long a delivered alert's buttons and link keep working. */
export const APNS_SIGNATURE_LIFETIME_S = 24 * 60 * 60;

const APNS_PAYLOAD_KEYS: ReadonlySet<string> = new Set(['aps', 'exp', 'sig', ...APNS_SIGNED_KEYS]);

const isApnsPayload = (payload: Record<string, unknown>) =>
  typeof payload.aps === 'object' &&
  payload.aps !== null &&
  !Array.isArray(payload.aps) &&
  Object.keys(payload).every((key) => APNS_PAYLOAD_KEYS.has(key));

/** What Visor sends to the stateless APNs relay Worker so it can sign and forward to Apple. */
export const ApnsRelayRequestSchema = z.strictObject({
  token: ApnsTokenSchema,
  environment: ApnsEnvironmentSchema,
  type: ApnsPushTypeSchema,
  payload: z.record(z.string(), z.unknown()).check(z.refine(isApnsPayload)),
  collapseId: z.optional(z.string().check(z.minLength(1), z.maxLength(200))),
});

export type ApnsRelayRequest = z.infer<typeof ApnsRelayRequestSchema>;

/** What the APNs relay Worker returns from Apple's response. */
export const ApnsRelayResponseSchema = z.object({
  status: z.number(),
  reason: z.optional(z.string()),
  /** Which of Apple's environments answered, which is the token's own when it took the push. */
  environment: ApnsEnvironmentSchema,
});

/** The iPhone app's device token, and whether it was built for Apple's sandbox. */
export const ApnsRegisterSchema = z.strictObject({
  token: ApnsTokenSchema,
  environment: ApnsEnvironmentSchema,
});

export type ApnsRegister = z.infer<typeof ApnsRegisterSchema>;

/** The phone signing out, so this instance stops sending to it. */
export const ApnsUnregisterSchema = z.strictObject({ token: ApnsTokenSchema });

/**
 * A phone's Live Activity update or push-to-start token paired with the device token of the phone
 * it belongs to. The environment defaults to that of the device registered last.
 */
export const ApnsActivitySchema = z.strictObject({
  token: ApnsTokenSchema,
  device: ApnsTokenSchema,
  environment: z.optional(ApnsEnvironmentSchema),
});

export type ApnsActivity = z.infer<typeof ApnsActivitySchema>;

export const ApnsActivityStartSchema = ApnsActivitySchema;

export type ApnsActivityStart = ApnsActivity;

/** Turns iPhone push notifications on or off through Visor's stateless push relay. */
export const ApnsToggleSchema = z.strictObject({
  enabled: z.boolean(),
});

export const LIVE_ACTIVITY_DISMISS_S = 15 * 60;

/**
 * What a Live Activity has room for: the island and the Lock Screen fit three rows, which also keeps
 * a push under the 4 KB APNs takes, and each row's title, stage and the lead's detail are clipped.
 */
export const LIVE_ACTIVITY_LIMITS = { runs: 3, title: 80, stage: 40, detail: 200 } as const;

/** The heartbeat and memory run chats of their own in the background, which the owner never waits on. */
export const LIVE_ACTIVITY_HIDDEN_ORIGINS = [
  'heartbeat',
  'memory',
] as const satisfies readonly ChatOrigin[];
