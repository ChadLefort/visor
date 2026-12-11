import { createHash } from 'node:crypto';

import type {
  ApnsActivity,
  ApnsEnvironment,
  ApnsRegister,
  ApnsRegistered,
  PushDeviceView,
  PushSettingsView,
} from '@visor/shared/notifications/push';
import { isRexNoticePath } from '@visor/shared/rex/rex';

import { deviceFrom, MAX_DEVICES } from './config';
import type { ApnsStartToken, PushConfig, PushSubscribe } from './config';
import { createPushKey } from './envelope';
import { withoutPhones } from './phones';
import { save } from './state';
import type { PushState } from './state';
import { createVapidKeys, sendPush } from './web-push';
import type { VapidKeys } from './web-push';

type DevicePayload = { title: string; body: string; url: string; tag: string };

const takeStock = async (state: PushState) => {
  if (state.listening) return;

  state.watch(await state.options.dashboard(), await state.options.quietChats());
  state.listening = true;
};

export const vapid = async (state: PushState): Promise<VapidKeys> => {
  if (state.config.vapid) return state.config.vapid;

  const keys = await createVapidKeys();

  await save(state, { ...state.config, vapid: keys });

  return keys;
};

// Stands for a device where the owner removes it, since its endpoint or token is what sends to it.
const deviceId = (address: string) =>
  createHash('sha256').update(address).digest('hex').slice(0, 16);

const listed = ({ devices, apnsDevices }: PushConfig): PushDeviceView[] => [
  ...devices.map(({ endpoint, addedAt }) => ({
    id: deviceId(endpoint),
    kind: 'browser' as const,
    service: new URL(endpoint).hostname,
    ...(addedAt ? { addedAt } : {}),
  })),
  ...apnsDevices.map(({ token, registeredAt }) => ({
    id: deviceId(token),
    kind: 'phone' as const,
    addedAt: registeredAt,
  })),
];

export const view = ({ config, options, relayUrl, startError }: PushState): PushSettingsView => {
  const forward = options.link.forward();

  return {
    publicKey: config.vapid?.publicKey ?? '',
    devices: listed(config),
    apns: config.apnsEnabled,
    ...(relayUrl ? { relayUrl } : {}),
    ...(forward ? { forward } : {}),
    ...(startError ? { error: startError } : {}),
  };
};

// The web has no page for a Rex pane, so a browser's notice about one would open nothing.
export const sendToDevices = async (state: PushState, payload: DevicePayload, path: string) => {
  const keys = state.config.vapid;
  const devices = state.config.devices;

  if (!keys || !devices.length || isRexNoticePath(path)) return;

  const results = await Promise.all(
    devices.map((device) =>
      sendPush({
        subscription: device,
        payload,
        keys,
        subject: device.origin,
        fetch: state.options.fetch,
      }),
    ),
  );

  const gone = new Set(
    devices.flatMap((device, index) => (results[index] === 'gone' ? [device.endpoint] : [])),
  );

  if (gone.size) {
    await save(state, {
      ...state.config,
      devices: state.config.devices.filter((device) => !gone.has(device.endpoint)),
    });
  }
};

export const subscribe = async (state: PushState, input: PushSubscribe) => {
  const device = { ...deviceFrom(input), addedAt: new Date().toISOString() };
  const others = state.config.devices.filter((item) => item.endpoint !== device.endpoint);

  await takeStock(state).catch(() => {
    // A new subscription can still be saved when the initial dashboard read fails.
  });
  await save(state, { ...state.config, devices: [...others, device].slice(-MAX_DEVICES) });

  return view(state);
};

export const removeDevice = async (state: PushState, id: string) => {
  const phones = new Set(
    state.config.apnsDevices.flatMap(({ token }) => (deviceId(token) === id ? [token] : [])),
  );

  await save(state, {
    ...withoutPhones(state.config, phones),
    devices: state.config.devices.filter(({ endpoint }) => deviceId(endpoint) !== id),
  });

  return view(state);
};

export const unsubscribe = async (state: PushState, { endpoint }: { endpoint?: string }) => {
  await save(state, {
    ...state.config,
    devices: state.config.devices.filter((item) => item.endpoint !== endpoint),
  });

  return view(state);
};

// Something new to send to, so the next poll reads the dashboard even with no commit since.
const readAgain = async (state: PushState, next: PushConfig) => {
  await takeStock(state).catch(() => {
    // A new token can still be saved when the initial dashboard read fails.
  });
  await save(state, next);
  state.read = undefined;
};

// The app registers each time it opens, with the credential the relay gave it. Its key stays the
// same across those, so the notices already on its screen keep working. A credential the relay
// refused, as after its secret changed, has the app attest again and register with the new one.
export const registerPhone = async (
  state: PushState,
  input: ApnsRegister,
): Promise<ApnsRegistered> => {
  const token = input.token.toLowerCase();
  const known = state.config.apnsDevices.find((item) => item.token === token);
  const others = state.config.apnsDevices.filter((item) => item.token !== token);
  const refused = known?.credentialRefused && known.relayCredential === input.relayCredential;

  const phone = {
    token,
    environment: input.environment,
    relayCredential: input.relayCredential,
    pushKey: known?.pushKey ?? createPushKey(),
    registeredAt: known?.registeredAt ?? new Date().toISOString(),
    ...(refused ? { credentialRefused: true as const } : {}),
  };

  await readAgain(state, {
    ...state.config,
    apnsDevices: [...others, phone].slice(-MAX_DEVICES),
  });

  return {
    pushKey: phone.pushKey,
    device: deviceId(token),
    ...(refused ? { attest: true as const } : {}),
  };
};

export const unregisterPhone = (state: PushState, token: string) =>
  save(state, withoutPhones(state.config, new Set([token.toLowerCase()])));

// The app sends activity tokens without an environment; they share their own phone's.
const environmentOf = ({ config }: PushState, device: string, environment?: ApnsEnvironment) =>
  environment ??
  config.apnsDevices.find((phone) => phone.token === device)?.environment ??
  config.apnsDevices.at(-1)?.environment ??
  'production';

const phoneTokenOf = (
  state: PushState,
  { token, device, environment }: ApnsActivity,
): ApnsStartToken => ({
  token: token.toLowerCase(),
  device: device.toLowerCase(),
  environment: environmentOf(state, device.toLowerCase(), environment),
});

const replacing = (list: ApnsStartToken[], next: ApnsStartToken) =>
  [...list.filter((item) => item.token !== next.token && item.device !== next.device), next].slice(
    -MAX_DEVICES,
  );

export const registerActivity = (state: PushState, input: ApnsActivity) =>
  readAgain(state, {
    ...state.config,
    activities: replacing(state.config.activities, phoneTokenOf(state, input)),
  });

export const registerActivityStart = (state: PushState, input: ApnsActivity) =>
  readAgain(state, {
    ...state.config,
    activityStarts: replacing(state.config.activityStarts, phoneTokenOf(state, input)),
  });

export const setApnsEnabled = async (state: PushState, enabled: boolean) => {
  const next = { ...state.config, apnsEnabled: enabled };

  if (enabled) await readAgain(state, next);
  else await save(state, next);

  return view(state);
};
