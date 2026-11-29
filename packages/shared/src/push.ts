import * as z from 'zod/mini';

import { RexPromptIdSchema } from './rex-prompt';
import { SITE_ORIGIN } from './site';
import type { ChatOrigin } from './types';

/** A linked instance posts its notices here, to the one that leads, each one signed. */
export const PUSH_RELAY_PATH = '/api/push/relay';

/** Default stateless APNs relay for instances without their own Apple Push signing key. */
export const DEFAULT_APNS_RELAY_URL = SITE_ORIGIN;

/** Path on the APNs relay Worker that signs and forwards one notification to Apple. */
export const APNS_RELAY_PUSH_PATH = '/push';

/** Where the phone asks the relay for a challenge to attest its key over: `{ challenge }`. */
export const APNS_RELAY_CHALLENGE_PATH = `${APNS_RELAY_PUSH_PATH}/challenge`;

/** Where the phone trades an App Attest attestation for its credential: `{ credential }`. */
export const APNS_RELAY_REGISTER_PATH = `${APNS_RELAY_PUSH_PATH}/register`;

/** What every alert shows until the phone reads it, which is all Apple and the relay ever see. */
export const ALERT_PLACEHOLDER = { title: 'Visor', body: "Open Visor to see what's new." } as const;

/** What the phone shows in place of an alert it couldn't read. */
export const ALERT_UNREADABLE_BODY = "A notification couldn't be read.";

/**
 * How an alert is sealed for one phone: AES-256-GCM under HKDF-SHA256 of the phone's push key, with
 * no salt and this info, over this additional data. `push-envelope.fixtures.json` holds cases both
 * ends read.
 */
export const PUSH_ENVELOPE = {
  info: 'visor-push-enc-1',
  aad: 'visor-push-1',
  field: 'enc',
} as const;

/** Set in an alert's userInfo only once the phone read it, so the app acts on nothing else. */
export const APNS_VERIFIED_KEY = 'visor.verified';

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
  /** The push relay this instance sends iPhone notifications through, which the phone registers with. */
  relayUrl: z.optional(z.string()),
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
  /** The blocked Rex prompt this notice shows, which its actions answer. */
  promptId: z.optional(RexPromptIdSchema),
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

/**
 * What a Live Activity has room for: the island and the Lock Screen fit three rows, which also keeps
 * a push under the 4 KB APNs takes, and each row's title, stage and the lead's detail are clipped.
 */
export const LIVE_ACTIVITY_LIMITS = { runs: 3, title: 80, stage: 40, detail: 200 } as const;

/** How long a delivered alert's buttons and link keep working. */
export const APNS_ALERT_LIFETIME_S = 24 * 60 * 60;

/** The longest sealed alert that keeps the relay's payload within the 4 KB APNs takes. */
export const APNS_ENVELOPE_MAX = 3800;

/**
 * What an alert says once the phone opens it: what it shows, the conversation, page or linked
 * instance a tap opens, the terminal prompt or workflow stage its buttons answer, and when it stops
 * working, in Unix seconds.
 */
export const ApnsAlertContentSchema = z.strictObject({
  title: z.string(),
  body: z.string(),
  exp: z.int(),
  category: z.optional(ApnsCategorySchema),
  threadId: z.optional(z.string()),
  key: z.optional(z.string()),
  path: z.optional(z.string()),
  url: z.optional(z.string()),
  promptId: z.optional(z.string()),
  stage: z.optional(z.string()),
});

export type ApnsAlertContent = z.infer<typeof ApnsAlertContentSchema>;

const LiveActivityRunSchema = z.strictObject({
  key: z.string().check(z.minLength(1), z.maxLength(200)),
  title: z.string().check(z.maxLength(LIVE_ACTIVITY_LIMITS.title)),
  stage: z.string().check(z.maxLength(LIVE_ACTIVITY_LIMITS.stage)),
  /** The stage's id, which an Approve names back; a chat has none. */
  stageId: z.optional(z.string().check(z.maxLength(LIVE_ACTIVITY_LIMITS.stage))),
  stageIndex: z.int().check(z.gte(0)),
  stageCount: z.int().check(z.gte(1)),
  /**
   * `reply` for a chat whose finished reply the owner hasn't read. `completed` and `done` (stopped
   * or waiting) only once the activity ends.
   */
  status: z.enum(['running', 'approval', 'blocked', 'question', 'reply', 'completed', 'done']),
  /** Seconds since 1970. */
  startedAt: z.int(),
  /** Set only for a chat, which has no stages: its stage is its status line, as "Working". */
  chat: z.optional(z.literal(true)),
});

/**
 * The one Live Activity a phone shows for every run, as `RunsActivity` in the iPhone app: the runs
 * it shows, how many run and wait on the owner in all, and what the lead run is doing or needs.
 */
export const LiveActivityContentSchema = z.strictObject({
  runs: z.array(LiveActivityRunSchema).check(z.maxLength(LIVE_ACTIVITY_LIMITS.runs)),
  running: z.int().check(z.gte(0)),
  needs: z.int().check(z.gte(0)),
  detail: z.string().check(z.maxLength(LIVE_ACTIVITY_LIMITS.detail)),
});

export type LiveActivityContent = z.infer<typeof LiveActivityContentSchema>;

const liveActivityEvent = {
  timestamp: z.int(),
  'content-state': LiveActivityContentSchema,
};

// A Live Activity can't pass through the phone's service extension, so it goes to Apple as it is,
// and the relay takes only what an activity shows.
const LiveActivityApsSchema = z.discriminatedUnion('event', [
  z.strictObject({ event: z.literal('update'), ...liveActivityEvent }),
  z.strictObject({ event: z.literal('end'), ...liveActivityEvent, 'dismissal-date': z.int() }),
  z.strictObject({
    event: z.literal('start'),
    ...liveActivityEvent,
    'attributes-type': z.literal('VisorActivityAttributes'),
    attributes: z.strictObject({}),
    alert: z.strictObject({
      title: z.string().check(z.maxLength(LIVE_ACTIVITY_LIMITS.title)),
      body: z.string().check(z.maxLength(LIVE_ACTIVITY_LIMITS.detail)),
    }),
  }),
]);

/** What the relay gave a phone for its device token: base64url of an HMAC-SHA256. */
const RelayCredentialSchema = z.string().check(z.regex(/^[\w-]{43}$/));

const relayed = {
  token: ApnsTokenSchema,
  environment: ApnsEnvironmentSchema,
  credential: RelayCredentialSchema,
  collapseId: z.optional(z.string().check(z.minLength(1), z.maxLength(200))),
};

/**
 * What Visor sends to the stateless APNs relay Worker, which checks the credential the phone got
 * from it, then signs and forwards to Apple. An alert is sealed for the phone, and the relay puts
 * its own placeholder in front. A Live Activity names the phone it's on, whose credential it
 * carries.
 */
export const ApnsRelayRequestSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('alert'),
    ...relayed,
    enc: z.string().check(z.regex(/^[\w-]+$/), z.maxLength(APNS_ENVELOPE_MAX)),
  }),
  z.strictObject({
    type: z.literal('liveactivity'),
    ...relayed,
    device: ApnsTokenSchema,
    payload: z.strictObject({ aps: LiveActivityApsSchema }),
  }),
]);

export type ApnsRelayRequest = z.infer<typeof ApnsRelayRequestSchema>;

/** What the APNs relay Worker returns from Apple's response. */
export const ApnsRelayResponseSchema = z.object({
  status: z.number(),
  reason: z.optional(z.string()),
});

/**
 * What the phone posts to the relay to prove it's Visor's app on a real Apple device. Its key was
 * attested with clientDataHash = SHA-256 of the UTF-8 of challenge, token and environment joined,
 * each as written here. keyId and attestation are standard base64, as App Attest hands them out;
 * the challenge is base64url, as the relay gave it.
 */
export const AppAttestRegisterSchema = z.strictObject({
  keyId: z.string().check(z.regex(/^[\d+/A-Za-z]{43}=$/)),
  attestation: z
    .string()
    .check(
      z.regex(/^(?:[\d+/A-Za-z]{4})+(?:[\d+/A-Za-z]{2}==|[\d+/A-Za-z]{3}=)?$/),
      z.maxLength(12_000),
    ),
  challenge: z.string().check(z.regex(/^[\w-]{54}$/)),
  token: ApnsTokenSchema,
  environment: ApnsEnvironmentSchema,
});

/** What the relay answers at `APNS_RELAY_CHALLENGE_PATH`: base64url, good for five minutes. */
export type AppAttestChallenge = { challenge: string };

/** What the relay answers at `APNS_RELAY_REGISTER_PATH`, which the phone sends its Visor. */
export type AppAttestCredential = { credential: string };

/**
 * The iPhone app's device token, whether it was built for Apple's sandbox, and the credential the
 * relay gave it for them, which every push to it carries.
 */
export const ApnsRegisterSchema = z.strictObject({
  token: ApnsTokenSchema,
  environment: ApnsEnvironmentSchema,
  relayCredential: RelayCredentialSchema,
});

export type ApnsRegister = z.infer<typeof ApnsRegisterSchema>;

/**
 * What registering answers: the key this instance seals the phone's alerts with, and `attest` when
 * the relay refused the credential sent, as after its secret changed, so the phone attests again
 * and registers with the credential that gives it.
 */
export type ApnsRegistered = { pushKey: string; attest?: true };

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

/** The heartbeat and memory run chats of their own in the background, which the owner never waits on. */
export const LIVE_ACTIVITY_HIDDEN_ORIGINS = [
  'heartbeat',
  'memory',
] as const satisfies readonly ChatOrigin[];
