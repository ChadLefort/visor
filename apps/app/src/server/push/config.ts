import { instanceOrigin } from '@visor/shared/link/instances';
import { ApnsRegisterSchema, ApnsTokenSchema } from '@visor/shared/notifications/push';
import type { ApnsRegister } from '@visor/shared/notifications/push';
import * as z from 'zod';

import { fromBase64Url } from './web-push';
import type { PushSubscription, VapidKeys } from './web-push';

export type Device = PushSubscription & { origin: string; addedAt?: string };

export type ApnsDevice = ApnsRegister & {
  pushKey: string;
  registeredAt: string;
  credentialRefused?: true;
};

export type ApnsStartToken = Pick<ApnsRegister, 'token' | 'environment'> & { device: string };

export type PushConfig = {
  vapid?: VapidKeys;
  devices: Device[];
  apnsEnabled: boolean;
  apnsDevices: ApnsDevice[];
  activities: ApnsStartToken[];
  activityStarts: ApnsStartToken[];
  noticesShown: string[];
  noticesCleared: { id: string; at: number }[];
};

export const MAX_DEVICES = 20;

export const MAX_NOTICES = 500;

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
    return false;
  }
};

const EndpointSchema = z.string().max(2048).refine(pushService);

const DeviceSchema = z.object({
  endpoint: EndpointSchema,
  p256dh: decodedLength(65),
  auth: decodedLength(16),
  origin: z.string().refine((origin) => Boolean(instanceOrigin(origin))),
  addedAt: z.iso.datetime().optional(),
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

const StoredSchema = z.record(z.string(), z.unknown()).catch({});

const NoticeIdSchema = z.string().min(1).max(1000);

const ClearedNoticeSchema = z.object({ id: NoticeIdSchema, at: z.number() });

const PhoneSchema = z.object({
  token: ApnsTokenSchema,
  environment: ApnsRegisterSchema.shape.environment,
  relayCredential: ApnsRegisterSchema.shape.relayCredential,
  pushKey: decodedLength(32),
  registeredAt: z.iso.datetime(),
  credentialRefused: z.literal(true).optional(),
});

const StartTokenSchema = z.object({
  token: ApnsTokenSchema,
  environment: ApnsRegisterSchema.shape.environment,
  device: ApnsTokenSchema,
});

const listOf = <T>(value: unknown, schema: z.ZodType<T>, max: number) =>
  (Array.isArray(value) ? value : [])
    .flatMap((item) => {
      const parsed = schema.safeParse(item);

      return parsed.success ? [parsed.data] : [];
    })
    .slice(0, max);

export const parsePushConfig = (stored: unknown): PushConfig => {
  const config = StoredSchema.parse(stored);
  const keys = VapidSchema.safeParse(config.vapid);

  return {
    ...(keys.success ? { vapid: keys.data } : {}),
    devices: listOf(config.devices, DeviceSchema, MAX_DEVICES),
    apnsEnabled: config.apnsEnabled === true,
    apnsDevices: listOf(config.apnsDevices, PhoneSchema, MAX_DEVICES),
    activities: listOf(config.activities, StartTokenSchema, MAX_DEVICES),
    activityStarts: listOf(config.activityStarts, StartTokenSchema, MAX_DEVICES),
    noticesShown: listOf(config.noticesShown, NoticeIdSchema, MAX_NOTICES),
    noticesCleared: listOf(config.noticesCleared, ClearedNoticeSchema, MAX_NOTICES),
  };
};

export const withoutDevices = (config: PushConfig): PushConfig => ({
  ...config,
  devices: [],
  apnsDevices: [],
  activities: [],
  activityStarts: [],
});

export const SubscribeSchema = z.object({
  subscription: z.object({
    endpoint: EndpointSchema,
    keys: z.object({ p256dh: decodedLength(65), auth: decodedLength(16) }),
  }),
  origin: DeviceSchema.shape.origin,
});

export type PushSubscribe = z.infer<typeof SubscribeSchema>;

export const deviceFrom = ({ subscription, origin }: PushSubscribe): Device => ({
  endpoint: subscription.endpoint,
  p256dh: subscription.keys.p256dh,
  auth: subscription.keys.auth,
  origin,
});

export const UnsubscribeSchema = z.object({ endpoint: z.string().optional().catch(undefined) });
