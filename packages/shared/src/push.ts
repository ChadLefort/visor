import * as z from 'zod/mini';

/** A linked instance posts its notices here, to the one that leads, with its link key. */
export const PUSH_RELAY_PATH = '/api/push/relay';

/** Phone notifications as Connectors shows them; keys are never sent back. */
export const PushSettingsViewSchema = z.object({
  /** The VAPID key browsers subscribe with. */
  publicKey: z.string(),
  /** How many browsers and phones get this instance's notifications. */
  devices: z.number(),
  /** The linked instance that leads, which this one's notices go to. */
  forward: z.optional(z.string()),
  /** Why notifications couldn't start, or keep checking for anything new. */
  error: z.optional(z.string()),
});

export type PushSettingsView = z.infer<typeof PushSettingsViewSchema>;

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
