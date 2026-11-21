import { instanceOrigin } from '@visor/shared/instances';
import {
  type ApnsEnvironment,
  type ApnsKey,
  ApnsKeySchema,
  ApnsRegisterSchema,
  ApnsTokenSchema,
} from '@visor/shared/push';
import { parseRequest } from '@visor/shared/responses';
import * as z from 'zod';

import { isSigningKey } from './apns';
import { fromBase64Url, type PushSubscription, type VapidKeys } from './web-push';

/** A subscribed browser, with the page origin it subscribed from as the VAPID contact. */
export type Device = PushSubscription & { origin: string };

/** An iPhone's APNs device or push-to-start token, with the APNs environment its build uses. */
export type ApnsDevice = { token: string; environment: ApnsEnvironment };

/** A Live Activity's or push-to-start token, with the device token of the phone it's on. */
export type ApnsStartToken = ApnsDevice & { device: string };

/** A Live Activity's update token, and when the run it shows started, in ms. */
export type ApnsActivityToken = ApnsStartToken & { key: string; startedAt: number };

/** What the push secret row holds. */
export type PushConfig = {
  vapid?: VapidKeys;
  devices: Device[];
  apns?: ApnsKey;
  apnsDevices: ApnsDevice[];
  activities: ApnsActivityToken[];
  activityStarts: ApnsStartToken[];
};

export const MAX_DEVICES = 20;
export const MAX_ACTIVITIES = 20;

// Only the browsers' own push services, so a subscription can't point the server anywhere else.
const PUSH_SERVICES = [
  'fcm.googleapis.com',
  'push.apple.com',
  'push.services.mozilla.com',
  'notify.windows.com',
];

const decodedLength = (length: number) =>
  z
    .string()
    .regex(/^[\w-]+=*$/)
    .refine((value) => fromBase64Url(value).length === length);

const pushService = (endpoint: string) => {
  try {
    const url = new URL(endpoint);

    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      PUSH_SERVICES.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))
    );
  } catch {
    // Malformed endpoints cannot pass the push-service allowlist.

    return false;
  }
};

const EndpointSchema = z.string().max(2048).refine(pushService);

const DeviceSchema = z.object({
  endpoint: EndpointSchema,
  p256dh: decodedLength(65),
  auth: decodedLength(16),
  origin: z.string().refine((origin) => Boolean(instanceOrigin(origin))),
});

// Keys this instance made, kept in its own secrets. Keys made before web-push were kept as a JWK,
// whose `d` is the same private key, so the browsers subscribed with them keep working. The row
// takes the plain form the next time it's saved.
const VapidSchema = z.object({
  publicKey: decodedLength(65),
  privateKey: z.union([
    decodedLength(32),
    z.object({ d: decodedLength(32) }).transform(({ d }) => d),
  ]),
});

const StoredSchema = z
  .object({
    vapid: z.unknown().optional(),
    devices: z.unknown().optional(),
    apns: z.unknown().optional(),
    apnsDevices: z.unknown().optional(),
    activities: z.unknown().optional(),
    activityStarts: z.unknown().optional(),
  })
  .catch({});

const StartTokenSchema = z.object({
  token: z.unknown(),
  environment: z.unknown(),
  device: ApnsTokenSchema,
});

const ActivityTokenSchema = StartTokenSchema.extend({
  key: z.string().min(1).max(200),
  startedAt: z.number().int().nonnegative(),
});

// Each stored item on its own, so one that no longer reads doesn't lose the rest.
const listOf = <T>(value: unknown, read: (item: unknown) => T | undefined, max: number) => {
  const list = z.array(z.unknown()).safeParse(value);

  return (list.success ? list.data : [])
    .flatMap((item) => {
      const parsed = read(item);

      return parsed ? [parsed] : [];
    })
    .slice(0, max);
};

const apnsDeviceOf = (item: unknown): ApnsDevice | undefined => {
  const parsed = ApnsRegisterSchema.safeParse(item);

  return parsed.success ? parsed.data : undefined;
};

const startOf = (item: unknown): ApnsStartToken | undefined => {
  const parsed = StartTokenSchema.safeParse(item);

  if (!parsed.success) return undefined;

  const { token, environment, device } = parsed.data;
  const start = apnsDeviceOf({ token, environment });

  return start ? { ...start, device } : undefined;
};

const activityOf = (item: unknown): ApnsActivityToken | undefined => {
  const parsed = ActivityTokenSchema.safeParse(item);
  const start = startOf(item);

  return parsed.success && start
    ? { ...start, key: parsed.data.key, startedAt: parsed.data.startedAt }
    : undefined;
};

const deviceOf = ({ endpoint, p256dh, auth, origin }: z.infer<typeof DeviceSchema>): Device => ({
  endpoint,
  p256dh,
  auth,
  origin,
});

export const parsePushConfig = (stored: unknown): PushConfig => {
  const { vapid, devices, apns, apnsDevices, activities, activityStarts } =
    StoredSchema.parse(stored);

  const keys = VapidSchema.safeParse(vapid);
  const apnsKey = ApnsKeySchema.safeParse(apns);

  return {
    ...(keys.success
      ? { vapid: { publicKey: keys.data.publicKey, privateKey: keys.data.privateKey } }
      : {}),
    devices: listOf(
      devices,
      (item) => {
        const device = DeviceSchema.safeParse(item);

        return device.success ? deviceOf(device.data) : undefined;
      },
      MAX_DEVICES,
    ),
    ...(apnsKey.success ? { apns: apnsKey.data } : {}),
    apnsDevices: listOf(apnsDevices, apnsDeviceOf, MAX_DEVICES),
    activities: listOf(activities, activityOf, MAX_ACTIVITIES),
    activityStarts: listOf(activityStarts, startOf, MAX_DEVICES),
  };
};

/** The body the browser posts after subscribing: its PushSubscription JSON and the page origin. */
const SubscribeSchema = z.object({
  subscription: z.object({
    endpoint: EndpointSchema,
    keys: z.object({ p256dh: decodedLength(65), auth: decodedLength(16) }),
  }),
  origin: DeviceSchema.shape.origin,
});

export type PushSubscribe = z.infer<typeof SubscribeSchema>;

export const parseSubscription = (input: unknown) =>
  parseRequest(
    SubscribeSchema,
    input,
    "This browser's push subscription isn't one Visor can send to.",
  );

export const deviceFrom = ({ subscription, origin }: PushSubscribe): Device => ({
  endpoint: subscription.endpoint,
  p256dh: subscription.keys.p256dh,
  auth: subscription.keys.auth,
  origin,
});

const APNS_KEY_MESSAGE =
  "Send the APNs .p8 key's text, its 10-character Key ID, your Team ID and the app's bundle id.";

const SigningKeySchema = z.string().refine(isSigningKey);

/** The APNs key to save, checked to be the P-256 key Apple's .p8 files hold. */
export const parseApnsKey = (input: unknown): ApnsKey => {
  const saved = parseRequest(ApnsKeySchema, input, APNS_KEY_MESSAGE);

  parseRequest(SigningKeySchema, saved.key, APNS_KEY_MESSAGE);

  return saved;
};

/** Unsubscribing names the browser's endpoint; anything else matches no browser. */
export const UnsubscribeSchema = z.object({ endpoint: z.string().optional().catch(undefined) });
