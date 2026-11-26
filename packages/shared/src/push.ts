import * as z from 'zod/mini';

import type { ChatOrigin } from './types';

/** A linked instance posts its notices here, to the one that leads, with its link key. */
export const PUSH_RELAY_PATH = '/api/push/relay';

/** Phone notifications as Connectors shows them; keys are never sent back. */
export const PushSettingsViewSchema = z.object({
  /** The VAPID key browsers subscribe with. */
  publicKey: z.string(),
  /** How many browsers and phones get this instance's notifications. */
  devices: z.number(),
  /** Whether an APNs key is saved, so the iPhone app gets notifications too. */
  apns: z.boolean(),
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

/** The iPhone app's device token, and whether it was built for Apple's sandbox. */
export const ApnsRegisterSchema = z.strictObject({
  token: ApnsTokenSchema,
  environment: ApnsEnvironmentSchema,
});

export type ApnsRegister = z.infer<typeof ApnsRegisterSchema>;

export const ApnsUnregisterSchema = z.strictObject({ token: ApnsTokenSchema });

/**
 * The update token of a phone's one Live Activity, which shows all its runs, and the device token
 * of the phone it's on, which unregistering forgets it with. The environment defaults to that of
 * the device registered last.
 */
export const ApnsActivitySchema = z.strictObject({
  token: ApnsTokenSchema,
  device: ApnsTokenSchema,
  environment: z.optional(ApnsEnvironmentSchema),
});

export type ApnsActivity = z.infer<typeof ApnsActivitySchema>;

/**
 * The app's push-to-start token, which lets the server start a Live Activity, and the device token
 * of the phone it's on.
 */
export const ApnsActivityStartSchema = z.strictObject({
  token: ApnsTokenSchema,
  device: ApnsTokenSchema,
  environment: z.optional(ApnsEnvironmentSchema),
});

export type ApnsActivityStart = z.infer<typeof ApnsActivityStartSchema>;

const PEM_PROBLEM = 'Paste the whole .p8 file, from BEGIN PRIVATE KEY to END PRIVATE KEY.';
const TOPIC_PROBLEM = "The bundle ID looks like com.example.visor, as the iPhone app's is.";

/**
 * The owner's APNs signing key: the .p8 file's text, its Key ID, the developer Team ID and the
 * app's bundle id, each trimmed, and what to fix as Settings says it. Saved as a secret and never
 * sent back.
 */
export const ApnsKeySchema = z.strictObject({
  key: z
    .string()
    .check(z.trim(), z.maxLength(4096, PEM_PROBLEM), z.includes('BEGIN PRIVATE KEY', PEM_PROBLEM)),
  keyId: z
    .string()
    .check(z.trim(), z.regex(/^[A-Z\d]{10}$/, 'The Key ID is 10 letters and digits.')),
  teamId: z
    .string()
    .check(z.trim(), z.regex(/^[A-Z\d]{10}$/, 'The Team ID is 10 letters and digits.')),
  topic: z
    .string()
    .check(
      z.trim(),
      z.regex(/^[A-Za-z\d-]+(?:\.[A-Za-z\d-]+)+$/, TOPIC_PROBLEM),
      z.maxLength(155, TOPIC_PROBLEM),
    ),
});

export type ApnsKey = z.infer<typeof ApnsKeySchema>;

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
