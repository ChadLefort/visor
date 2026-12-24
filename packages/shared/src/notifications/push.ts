import * as z from 'zod/mini';

import type { ChatOrigin } from '../chats/ticket';
import { isAppPage } from '../navigation/app-page';
import { objectKeys } from '../object-keys';
import { RexPromptIdSchema } from '../rex/rex-prompt';
import { SITE_ORIGIN } from '../site';

export const PUSH_RELAY_PATH = '/api/push/relay';
export const PUSH_DESK_PATH = '/api/push/desk';

// oxlint-disable-next-line visor/comments -- the iOS contract generator carries these to the phone
/** The push routes under `/api`, which the iPhone app reads through its generated contract. */
export const PUSH_ROUTES = {
  settings: '/push',
  notices: '/push/notices',
  subscribe: '/push/subscribe',
  unsubscribe: '/push/unsubscribe',
  apnsEnabled: '/push/apns/enabled',
  register: '/push/apns/register',
  unregister: '/push/apns/unregister',
  activity: '/push/apns/activity',
  activityStart: '/push/apns/activity-start',
  removeDevice: '/push/devices/remove',
  dismissed: '/push/dismissed',
  presence: '/push/presence',
} as const;

/** Default stateless APNs relay for instances without their own Apple Push signing key. */
export const DEFAULT_APNS_RELAY_URL = SITE_ORIGIN;

export const APNS_RELAY_PUSH_PATH = '/push';

export const APNS_RELAY_CHALLENGE_PATH = `${APNS_RELAY_PUSH_PATH}/challenge`;

export const APNS_RELAY_REGISTER_PATH = `${APNS_RELAY_PUSH_PATH}/register`;

/** What every alert shows until the phone reads it, which is all Apple and the relay ever see. */
export const ALERT_PLACEHOLDER = { title: 'Visor', body: "Open Visor to see what's new." } as const;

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

// oxlint-disable-next-line visor/comments
/**
 * How a Live Activity run's buttons prove the phone's own Visor sent them: HMAC-SHA256 under
 * HKDF-SHA256 of the phone's push key, with no salt and this info, over the run's key, stage id,
 * stage, title, instance address and instance name, each as a 4 byte big-endian length and its UTF-8,
 * kept to its first `bytes` and written base64url. `push-envelope.fixtures.json` holds cases both
 * ends read.
 */
export const PUSH_RUN_MAC = { info: 'visor-push-run-1', bytes: 16 } as const;

// oxlint-disable-next-line visor/comments -- the wire layout the relay writes and servers read
/**
 * What the relay gives a phone for its device token: base64url of `bytes`, the time it was issued
 * in seconds as a big-endian `stampBytes` and then an HMAC-SHA256 shortened to fill the rest.
 */
export const RELAY_CREDENTIAL = {
  lifetimeS: 30 * 24 * 60 * 60,
  renewAfterS: 7 * 24 * 60 * 60,
  stampBytes: 4,
  bytes: 32,
} as const;

export const relayCredentialIssuedAt = (credential: string) =>
  Uint8Array.fromBase64(credential, { alphabet: 'base64url' })
    .subarray(0, RELAY_CREDENTIAL.stampBytes)
    .reduce((seconds, byte) => seconds * 256 + byte, 0);

/** Set in an alert's userInfo only once the phone read it, so the app acts on nothing else. */
export const APNS_VERIFIED_KEY = 'visor.verified';

const PushDeviceIdSchema = z.string().check(z.regex(/^[\da-f]{16}$/));

export const PushDeviceViewSchema = z.object({
  id: PushDeviceIdSchema,
  kind: z.enum(['browser', 'phone']),
  service: z.optional(z.string()),
  addedAt: z.optional(z.string()),
});

export type PushDeviceView = z.infer<typeof PushDeviceViewSchema>;

export const PushDeviceRemoveSchema = z.strictObject({ id: PushDeviceIdSchema });

export const PushSettingsViewSchema = z.object({
  publicKey: z.string(),
  devices: z.array(PushDeviceViewSchema),
  apns: z.boolean(),
  relayUrl: z.optional(z.string()),
  forward: z.optional(z.string()),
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
  VISOR_NOTICE: [],
} as const satisfies Record<string, readonly (keyof typeof APNS_ACTIONS)[]>;

export type ApnsCategory = keyof typeof APNS_CATEGORIES;

const ApnsCategorySchema = z.enum(objectKeys(APNS_CATEGORIES));

export const PushNoticeSchema = z.strictObject({
  title: z.string().check(z.maxLength(200)),
  body: z.string().check(z.maxLength(500)),
  path: z.string().check(z.maxLength(500), z.refine(isAppPage)),
  tag: z.string().check(z.maxLength(200)),
  category: z.optional(ApnsCategorySchema),
  promptId: z.optional(RexPromptIdSchema),
});

export type PushNotice = z.infer<typeof PushNoticeSchema>;

export const PUSH_NOTICES_PATH = `/api${PUSH_ROUTES.notices}`;

export const terminalNoticesPath = (page: string) =>
  `${PUSH_NOTICES_PATH}?${new URLSearchParams({ terminal: page })}`;

export const LINK_REQUEST_TAG = 'link request';

export const NOTICE_EVENTS = { notice: 'notice', withdraw: 'withdraw' } as const;

export const WithdrawnSchema = z.object({ ids: z.array(z.string()) });

export const ShownNoticeSchema = z.extend(PushNoticeSchema, {
  instance: z.optional(
    z.strictObject({
      url: z.string().check(z.maxLength(500)),
      name: z.string().check(z.maxLength(200)),
    }),
  ),
});

export type ShownNotice = z.infer<typeof ShownNoticeSchema>;

export const RelayedNoticeSchema = z.extend(PushNoticeSchema, {
  told: z.optional(z.literal(true)),
});

export type RelayedNotice = z.infer<typeof RelayedNoticeSchema>;

export const PushDesktopAnswerSchema = z.strictObject({ told: z.boolean() });

export type PushDesktopAnswer = z.infer<typeof PushDesktopAnswerSchema>;

export const PushPageSchema = z.string().check(z.regex(/^[\w-]{8,64}$/));

export const PushPresenceSchema = z.strictObject({
  page: PushPageSchema,
  conversation: z.optional(z.string().check(z.minLength(1), z.maxLength(200))),
  alerts: z.optional(z.literal(true)),
});

export type PushPresence = z.infer<typeof PushPresenceSchema>;

export const PRESENCE_EVERY_MS = 20_000;

export const PUSH_DESKTOP_PATH = '/api/push/desktop';

export const PUSH_CLEARED_PATH = '/api/push/cleared';

const NoticeTagSchema = z.string().check(z.maxLength(200));

export const PushClearedSchema = z.strictObject({
  notices: z
    .array(z.strictObject({ origin: z.string().check(z.maxLength(500)), tag: NoticeTagSchema }))
    .check(z.maxLength(200)),
});

export type PushCleared = z.infer<typeof PushClearedSchema>;

export const PushDismissedSchema = z.strictObject({
  ids: z
    .array(z.string().check(z.minLength(1), z.maxLength(1000)))
    .check(z.minLength(1), z.maxLength(200)),
  device: z.optional(z.string().check(z.maxLength(400))),
});

export type PushDismissed = z.infer<typeof PushDismissedSchema>;

export const PushDeskSchema = z.strictObject({ active: z.boolean(), visor: z.boolean() });

export type PushDesk = z.infer<typeof PushDeskSchema>;

export const ApnsTokenSchema = z.string().check(z.regex(/^(?:[\da-fA-F]{2}){32,200}$/));

const ApnsEnvironmentSchema = z.enum(['development', 'production']);

export type ApnsEnvironment = z.infer<typeof ApnsEnvironmentSchema>;

/**
 * What a Live Activity has room for: the island and the Lock Screen fit three rows, which also keeps
 * a push under the 4 KB APNs takes, and each row's title, stage and the lead's detail are clipped.
 */
export const LIVE_ACTIVITY_LIMITS = {
  runs: 3,
  title: 80,
  stage: 40,
  detail: 200,
  instance: 40,
  address: 200,
} as const;

export const APNS_ALERT_LIFETIME_S = 24 * 60 * 60;

/** The longest sealed alert that keeps the relay's payload within the 4 KB APNs takes. */
export const APNS_ENVELOPE_MAX = 3800;

export type ApnsAlertContent = {
  title: string;
  body: string;
  exp: number;
  category?: ApnsCategory;
  threadId?: string;
  key?: string;
  path?: string;
  url?: string;
  promptId?: string;
  stage?: string;
  id?: string;
  badge?: number;
};

export const ApnsBackgroundContentSchema = z.strictObject({
  cleared: z.optional(z.array(z.string())),
  badge: z.optional(z.int().check(z.gte(0))),
  exp: z.int(),
});

export type ApnsBackgroundContent = z.infer<typeof ApnsBackgroundContentSchema>;

// oxlint-disable-next-line visor/comments -- Live Activity status semantics
/**
 * `reply` for a chat whose finished reply the owner hasn't read. `completed` and `done` (stopped or
 * waiting) only once the activity ends.
 */
export const LIVE_ACTIVITY_STATUSES = [
  'running',
  'approval',
  'blocked',
  'question',
  'reply',
  'completed',
  'done',
] as const;

const LiveActivityRunSchema = z.strictObject({
  key: z.string().check(z.minLength(1), z.maxLength(200)),
  title: z.string().check(z.maxLength(LIVE_ACTIVITY_LIMITS.title)),
  stage: z.string().check(z.maxLength(LIVE_ACTIVITY_LIMITS.stage)),
  stageId: z.optional(z.string().check(z.maxLength(LIVE_ACTIVITY_LIMITS.stage))),
  stageIndex: z.int().check(z.gte(0)),
  stageCount: z.int().check(z.gte(1)),
  status: z.enum(LIVE_ACTIVITY_STATUSES),
  startedAt: z.int(),
  // oxlint-disable-next-line visor/comments
  /**
   * Set for a chat or an agent's Rex pane, which have no stages: its stage is its status line, as
   * "Working". A pane's key is its `rexPaneKey`.
   */
  chat: z.optional(z.literal(true)),
  instance: z.optional(
    z.strictObject({
      url: z.string().check(z.maxLength(LIVE_ACTIVITY_LIMITS.address)),
      name: z.string().check(z.maxLength(LIVE_ACTIVITY_LIMITS.instance)),
    }),
  ),
  mac: z.optional(z.string().check(z.regex(/^[\w-]{22}$/))),
});

export const LinkedActivitySchema = z.extend(
  z.omit(LiveActivityRunSchema, { key: true, startedAt: true, instance: true, mac: true }),
  {
    detail: z.string().check(z.maxLength(LIVE_ACTIVITY_LIMITS.detail)),
    quiet: z.optional(z.literal(true)),
  },
);

export type LinkedActivity = z.infer<typeof LinkedActivitySchema>;

export type AgentPaneActivity = {
  key: string;
  title: string;
  stage: string;
  status: 'running' | 'blocked';
  detail: string;
  since: string;
};

const LiveActivityContentSchema = z.strictObject({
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

const RelayCredentialSchema = z
  .string()
  .check(z.regex(new RegExp(`^[\\w-]{${Math.ceil((RELAY_CREDENTIAL.bytes * 4) / 3)}}$`)));

const relayed = {
  token: ApnsTokenSchema,
  environment: ApnsEnvironmentSchema,
  credential: RelayCredentialSchema,
  collapseId: z.optional(z.string().check(z.minLength(1), z.maxLength(200))),
};

export const ApnsRelayRequestSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('alert'),
    ...relayed,
    enc: z.string().check(z.regex(/^[\w-]+$/), z.maxLength(APNS_ENVELOPE_MAX)),
  }),
  z.strictObject({
    type: z.literal('background'),
    ...relayed,
    enc: z.optional(z.string().check(z.regex(/^[\w-]+$/), z.maxLength(APNS_ENVELOPE_MAX))),
  }),
  z.strictObject({
    type: z.literal('liveactivity'),
    ...relayed,
    device: ApnsTokenSchema,
    payload: z.strictObject({ aps: LiveActivityApsSchema }),
  }),
]);

export type ApnsRelayRequest = z.infer<typeof ApnsRelayRequestSchema>;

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

export type AppAttestCredential = { credential: string };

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
export type ApnsRegistered = { pushKey: string; device: string; attest?: true };

export const ApnsUnregisterSchema = z.strictObject({ token: ApnsTokenSchema });

export const ApnsActivitySchema = z.strictObject({
  token: ApnsTokenSchema,
  device: ApnsTokenSchema,
  environment: z.optional(ApnsEnvironmentSchema),
});

export type ApnsActivity = z.infer<typeof ApnsActivitySchema>;

export const ApnsToggleSchema = z.strictObject({
  enabled: z.boolean(),
});

export const LIVE_ACTIVITY_DISMISS_S = 15 * 60;

export const LIVE_ACTIVITY_HIDDEN_ORIGINS = [
  'heartbeat',
  'memory',
  'voice',
] as const satisfies readonly ChatOrigin[];
