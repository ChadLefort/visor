import { instanceOrigin } from '@visor/shared/link/instances';
import { ApnsRegisterSchema, ApnsTokenSchema } from '@visor/shared/notifications/push';
import type { ApnsRegister } from '@visor/shared/notifications/push';
import { parseRequest } from '@visor/shared/responses';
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

const StoredSchema = z
  .object({
    vapid: z.unknown().optional(),
    devices: z.unknown().optional(),
    apnsEnabled: z.unknown().optional(),
    apnsDevices: z.unknown().optional(),
    activities: z.unknown().optional(),
    activityStarts: z.unknown().optional(),
    noticesShown: z.unknown().optional(),
    noticesCleared: z.unknown().optional(),
  })
  .catch({});

const NoticeIdSchema = z.string().min(1).max(1000);

const ClearedNoticeSchema = z.object({ id: NoticeIdSchema, at: z.number() });

// A phone stored before the relay gave out credentials has none, so it's gone until its app
// registers again, which it does each time it opens.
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
  const parsed = PhoneSchema.safeParse(item);

  return parsed.success ? parsed.data : undefined;
};

const startOf = (item: unknown): ApnsStartToken | undefined => {
  const parsed = StartTokenSchema.safeParse(item);

  return parsed.success ? parsed.data : undefined;
};

export const parsePushConfig = (stored: unknown): PushConfig => {
  const {
    vapid,
    devices,
    apnsEnabled,
    apnsDevices,
    activities,
    activityStarts,
    noticesShown,
    noticesCleared,
  } = StoredSchema.parse(stored);

  const keys = VapidSchema.safeParse(vapid);

  return {
    ...(keys.success
      ? { vapid: { publicKey: keys.data.publicKey, privateKey: keys.data.privateKey } }
      : {}),
    devices: listOf(
      devices,
      (item) => {
        const device = DeviceSchema.safeParse(item);

        return device.success ? device.data : undefined;
      },
      MAX_DEVICES,
    ),
    apnsEnabled: apnsEnabled === true,
    apnsDevices: listOf(apnsDevices, apnsDeviceOf, MAX_DEVICES),
    activities: listOf(activities, startOf, MAX_DEVICES),
    activityStarts: listOf(activityStarts, startOf, MAX_DEVICES),
    noticesShown: listOf(noticesShown, (item) => NoticeIdSchema.safeParse(item).data, MAX_NOTICES),
    noticesCleared: listOf(
      noticesCleared,
      (item) => ClearedNoticeSchema.safeParse(item).data,
      MAX_NOTICES,
    ),
  };
};

export const withoutDevices = (config: PushConfig): PushConfig => ({
  ...config,
  devices: [],
  apnsDevices: [],
  activities: [],
  activityStarts: [],
});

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

export const UnsubscribeSchema = z.object({ endpoint: z.string().optional().catch(undefined) });
