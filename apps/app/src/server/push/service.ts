import { createHash } from 'node:crypto';

import { getLogger } from '@logtape/logtape';
import type { Dashboard } from '@visor/shared/dashboard';
import type { Instance } from '@visor/shared/instances';
import type { HeldReminders } from '@visor/shared/needs-you-calendar';
import {
  type ApnsActivity,
  type ApnsActivityStart,
  type ApnsEnvironment,
  type ApnsRegister,
  type ApnsRegistered,
  PUSH_RELAY_PATH,
  type PushDeviceView,
  type PushNotice,
  PushNoticeSchema,
  type PushPresence,
  type PushSettingsView,
} from '@visor/shared/push';
import { parseRequest, RequestError } from '@visor/shared/responses';
import { isRexNoticePath } from '@visor/shared/rex';
import { maskSecrets } from '@visor/shared/secret-text';

import type { SecretRow } from '@/server/database/secret-rows';
import { PEER_CALL_MS } from '@/server/link/peer-call';
import { certificateError } from '@/server/link/tls-errors';
import { createRateLimit } from '@/server/runtime/rate-limit';

import { createActivitySync } from './activities';
import { createApnsRelaySender } from './apns';
import {
  type Alert,
  alertMessage,
  alertRequest,
  noticeConversation,
  relayedMessage,
} from './apns-alerts';
import {
  type ApnsDevice,
  type ApnsStartToken,
  deviceFrom,
  MAX_DEVICES,
  parsePushConfig,
  type PushConfig,
  type PushSubscribe,
} from './config';
import { createPushKey } from './envelope';
import { createNoticeWatch, nextNotice } from './notices';
import { createPresence } from './presence';
import { createVapidKeys, sendPush, type VapidKeys } from './web-push';

const logger = getLogger(['visor', 'push', 'service']);

type PushOptions = {
  row: SecretRow;
  dashboard: () => Promise<Dashboard>;
  /**
   * How many commits could have changed the dashboard. A poll with the same count as the last, and
   * no snooze ended since, has nothing new to tell.
   */
  commits?: () => number;
  /** Chats already talking on Discord, which notifies on its own. */
  quietChats: () => Promise<ReadonlySet<string>>;
  /** Whether Home Assistant's or Google's calendars are read, which change without a commit. */
  externalCalendars?: () => Promise<boolean>;
  instances: () => Promise<Instance[]>;
  /** Linked instances: where this one's notices go, and which one sent a notice here. */
  link?: {
    forward: () =>
      | {
          url: string;
          headers: (path: string, body: string) => Record<string, string>;
          tls?: { ca: string[] };
        }
      | undefined;
    /**
     * Synced reminders this instance leaves to the leader. The dashboard carries them; a change
     * here, as when another instance is made lead, reads it again.
     */
    held?: () => HeldReminders;
  };
  /** The push services and other instances; tests pass a fake. */
  fetch?: typeof fetch;
  /** Stateless Cloudflare Worker APNs relay URL for opted-in iPhone notifications. */
  apnsRelayUrl?: string;
};

type PushState = {
  options: PushOptions;
  watch: ReturnType<typeof createNoticeWatch>;
  presence: ReturnType<typeof createPresence>;
  relayUrl?: string;
  apnsRelay?: ReturnType<typeof createApnsRelaySender>;
  activities: ReturnType<typeof createActivitySync>;
  config: PushConfig;
  /** How often each linked instance may still have a notice sent on, by its address. */
  relayLimits: Map<string, () => boolean>;
  polling: boolean;
  /** Whether anything listened at the last poll; the first poll that has someone only takes stock. */
  listening: boolean;
  /**
   * The commit count and held reminders the last dashboard was read with, and when it could next
   * say something new with neither changing: a snooze ending, an event or todo coming due, or
   * another calendar changing.
   */
  read?: { commits: number; held: string; until: number };
  startError?: string;
};

type DevicePayload = { title: string; body: string; url: string; tag: string };

/** What one linked instance may have sent on to the leader's browsers and phones each minute. */
const RELAYED_PER_MINUTE = 30;

const apnsRelayOf = (state: PushState) => (state.config.apnsEnabled ? state.apnsRelay : undefined);

const apnsAudience = (state: PushState) => {
  const { apnsDevices, activities, activityStarts } = state.config;

  return (
    Boolean(apnsRelayOf(state)) &&
    apnsDevices.length + activities.length + activityStarts.length > 0
  );
};

const audience = (state: PushState) =>
  state.config.devices.length > 0 || apnsAudience(state) || Boolean(state.options.link?.forward());

const save = async (state: PushState, next: PushConfig) => {
  state.config = next;
  await state.options.row.write(next);
};

// A phone that's gone takes its Live Activity and push-to-start tokens with it.
const withoutPhones = (config: PushConfig, gone: ReadonlySet<string>): PushConfig => ({
  ...config,
  apnsDevices: config.apnsDevices.filter(({ token }) => !gone.has(token)),
  activities: config.activities.filter(({ device }) => !gone.has(device)),
  activityStarts: config.activityStarts.filter(({ device }) => !gone.has(device)),
});

type CredentialVerdict = { credential: string; refused: boolean };

const judged = (phone: ApnsDevice, verdict: CredentialVerdict | undefined): ApnsDevice => {
  if (verdict?.credential !== phone.relayCredential) return phone;

  if (verdict.refused)
    return phone.credentialRefused ? phone : { ...phone, credentialRefused: true };

  if (!phone.credentialRefused) return phone;

  const { credentialRefused: _cleared, ...accepted } = phone;

  return accepted;
};

// What the relay said of each phone's credential, by its token: a refusal marks it so the phone
// attests again, and a delivery clears a mark, as after a wrong secret is deployed and then put
// back. A credential the phone has replaced since the push went out stays as it is.
const noteCredentials = async (
  state: PushState,
  verdicts: ReadonlyMap<string, CredentialVerdict>,
) => {
  if (!verdicts.size) return;

  const phones = state.config.apnsDevices.map((phone) => judged(phone, verdicts.get(phone.token)));

  if (phones.every((phone, index) => phone === state.config.apnsDevices[index])) return;

  await save(state, { ...state.config, apnsDevices: phones });
};

// What's already happened when someone starts listening is taken as seen, so only what comes after
// is sent.
const takeStock = async (state: PushState) => {
  if (state.listening) return;

  state.watch(await state.options.dashboard(), await state.options.quietChats());
  state.listening = true;
};

const vapid = async (state: PushState): Promise<VapidKeys> => {
  if (state.config.vapid) return state.config.vapid;

  const keys = createVapidKeys();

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

const view = ({ config, options, relayUrl, startError }: PushState): PushSettingsView => {
  const forward = options.link?.forward()?.url;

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
const sendToDevices = async (state: PushState, payload: DevicePayload, path: string) => {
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

  if (gone.size)
    await save(state, {
      ...state.config,
      devices: state.config.devices.filter((device) => !gone.has(device.endpoint)),
    });
};

const sendToPhones = async (state: PushState, alert: Alert) => {
  const relay = apnsRelayOf(state);
  const phones = state.config.apnsDevices;

  if (!relay || !phones.length) return;

  const now = Date.now();

  const results = await Promise.all(
    phones.map((phone) => relay.send(alertRequest(alert, phone, now))),
  );

  const gone = new Set(
    phones.flatMap((phone, index) => (results[index] === 'gone' ? [phone.token] : [])),
  );

  if (gone.size) await save(state, withoutPhones(state.config, gone));

  await noteCredentials(
    state,
    new Map(
      phones.flatMap((phone, index) => {
        const result = results[index];

        return result === 'refused' || result === 'sent'
          ? [[phone.token, { credential: phone.relayCredential, refused: result === 'refused' }]]
          : [];
      }),
    ),
  );
};

const forward = async ({ options }: PushState, notice: PushNotice) => {
  const target = options.link?.forward();

  if (!target) return;

  const send = options.fetch ?? fetch;
  const body = JSON.stringify(notice);

  const failed = await send(`${target.url}${PUSH_RELAY_PATH}`, {
    ...(target.tls ? { tls: target.tls } : {}),
    method: 'POST',
    headers: { ...target.headers(PUSH_RELAY_PATH, body), 'Content-Type': 'application/json' },
    body,
    // Signed for the leader's address alone, so it goes only where it was meant to.
    redirect: 'error',
    signal: AbortSignal.timeout(PEER_CALL_MS),
  })
    .then(async (response) => {
      await response.body?.cancel().catch(() => {
        // The status says whether it arrived; its unused body may already be closed.
      });

      return response.ok ? undefined : `status ${response.status}`;
    })
    .catch((error: unknown) => certificateError(error) ?? 'no answer');

  if (failed)
    logger.warning('A notification could not be forwarded to the leading instance: {reason}', {
      reason: failed,
    });
};

// Every notice leaves Visor for a push service, the relay, Apple or another instance, so what
// looks like a secret in its words is masked on the way out.
const masked = <T extends { title: string; body: string }>(notice: T): T => ({
  ...notice,
  title: maskSecrets(notice.title),
  body: maskSecrets(notice.body),
});

// A notice of Visor's own, like a link request, has no conversation and so no actions on the phone.
// While this instance's desktop app is in front, the owner's at it, so nothing goes to a phone.
const notify = async (state: PushState, said: PushNotice, dashboard?: Dashboard) => {
  if (state.presence.desktopFocused()) return;

  const notice = masked(said);

  await Promise.allSettled([
    sendToDevices(state, { ...notice, url: notice.path }, notice.path),
    sendToPhones(
      state,
      alertMessage(notice, dashboard && noticeConversation(dashboard, notice.path)),
    ),
    forward(state, notice),
  ]);
};

// Live Activities follow their conversations whether or not the owner is looking; only a start,
// which alerts, waits for the owner to be away from what it's about.
const syncActivities = async (
  state: PushState,
  dashboard: Dashboard,
  now: number,
  quiet: ReadonlySet<string>,
) => {
  const relay = apnsRelayOf(state);

  // It looks even with no activity yet, to know when each run began for one registered later.
  if (!relay) return;

  const before = state.config;
  const verdicts = new Map<string, CredentialVerdict>();

  const { activities, starts } = await state.activities.sync({
    dashboard,
    now,
    activities: before.activities,
    starts: before.activityStarts,
    quiet,
    focused: state.presence.desktopFocused(),
    // A Live Activity's push carries the credential of the phone it's on. Its token can reach here
    // before the phone has registered, which waits on App Attest, so it's kept for the next try;
    // a phone that goes away takes its activities with it.
    send: async (activity, message) => {
      const phone = state.config.apnsDevices.find(({ token }) => token === activity.device);

      if (!phone) return 'failed';

      const result = await relay.send({
        type: 'liveactivity',
        token: activity.token,
        device: activity.device,
        environment: activity.environment,
        credential: phone.relayCredential,
        ...message,
      });

      // In another environment than its phone's, the credential can't have been for it.
      if (activity.environment === phone.environment && (result === 'refused' || result === 'sent'))
        verdicts.set(phone.token, {
          credential: phone.relayCredential,
          refused: result === 'refused',
        });

      return result === 'refused' ? 'failed' : result;
    },
  });

  await noteCredentials(state, verdicts);

  const dropped = new Set(
    [...before.activities, ...before.activityStarts].flatMap(({ token }) =>
      [...activities, ...starts].some((kept) => kept.token === token) ? [] : [token],
    ),
  );

  // Tokens registered while the pushes were out stay.
  if (dropped.size)
    await save(state, {
      ...state.config,
      activities: state.config.activities.filter(({ token }) => !dropped.has(token)),
      activityStarts: state.config.activityStarts.filter(({ token }) => !dropped.has(token)),
    });
};

// A snoozed ticket's notice comes back when the snooze ends, with no commit to say so.
const snoozeEnds = (dashboard: Dashboard, now: number) =>
  Math.min(
    ...dashboard.tickets.flatMap((ticket) => {
      const until = ticket.snoozedUntil ? Date.parse(ticket.snoozedUntil) : Number.NaN;

      return until > now ? [until] : [];
    }),
  );

// Home Assistant's and Google's calendars change without a commit, so they're read again this often.
const EXTERNAL_REFRESH_MS = 2 * 60_000;
// The dashboard's days of events move on with the clock, so it's read at least this often.
const CALENDAR_REFRESH_MS = 60 * 60_000;

const readAgainAt = (dashboard: Dashboard, now: number, external: boolean) =>
  Math.min(
    snoozeEnds(dashboard, now),
    nextNotice(dashboard, now),
    now + (external ? EXTERNAL_REFRESH_MS : CALENDAR_REFRESH_MS),
  );

const heldNow = ({ options }: PushState) => JSON.stringify(options.link?.held?.() ?? {});

const unchanged = (state: PushState, commits: number) =>
  state.listening &&
  state.read !== undefined &&
  state.read.commits === commits &&
  state.read.held === heldNow(state) &&
  Date.now() < state.read.until;

const poll = async (state: PushState) => {
  if (state.polling) return;

  if (!audience(state)) {
    state.listening = false;

    return;
  }

  const commits = state.options.commits?.();

  if (commits !== undefined && unchanged(state, commits)) return;

  state.polling = true;
  state.read = undefined;

  const held = heldNow(state);

  try {
    const [dashboard, quiet, external] = await Promise.all([
      state.options.dashboard(),
      state.options.quietChats(),
      state.options.externalCalendars?.() ?? false,
    ]);

    // One time for both, so a snooze ending between two looks at the clock is neither still quiet
    // nor already over, which would leave nothing to read the dashboard again for it.
    const now = Date.now();

    // What the owner has in view is taken as seen, so it never comes back as a notice later.
    const seen = new Set([...quiet, ...state.presence.viewing()]);
    const notices = state.watch(dashboard, seen, now);

    if (commits !== undefined)
      state.read = { commits, held, until: readAgainAt(dashboard, now, external) };

    // Forwarding starts whenever a link forms, so the first poll with someone listening takes stock.
    if (state.listening)
      await Promise.all(notices.map((notice) => notify(state, notice, dashboard)));

    await syncActivities(state, dashboard, now, seen);

    state.listening = true;
  } catch (error) {
    // The next poll tries again; notifications never interrupt the app.
    logger.warning('Notifications could not read the dashboard: {error}', { error });
  } finally {
    state.polling = false;
  }
};

const subscribe = async (state: PushState, input: PushSubscribe) => {
  const device = { ...deviceFrom(input), addedAt: new Date().toISOString() };
  const others = state.config.devices.filter((item) => item.endpoint !== device.endpoint);

  await takeStock(state).catch(() => {
    // A new subscription can still be saved when the initial dashboard read fails.
  });
  await save(state, { ...state.config, devices: [...others, device].slice(-MAX_DEVICES) });

  return view(state);
};

const removeDevice = async (state: PushState, id: string) => {
  const phones = new Set(
    state.config.apnsDevices.flatMap(({ token }) => (deviceId(token) === id ? [token] : [])),
  );

  await save(state, {
    ...withoutPhones(state.config, phones),
    devices: state.config.devices.filter(({ endpoint }) => deviceId(endpoint) !== id),
  });

  return view(state);
};

const unsubscribe = async (state: PushState, { endpoint }: { endpoint?: string }) => {
  await save(state, {
    ...state.config,
    devices: state.config.devices.filter((item) => item.endpoint !== endpoint),
  });

  return view(state);
};

const relay = async (state: PushState, url: string, input: unknown) => {
  const instance = (await state.options.instances()).find((item) => item.url === url);

  if (!instance) return false;

  const allowed = state.relayLimits.get(instance.url) ?? createRateLimit(RELAYED_PER_MINUTE);

  state.relayLimits.set(instance.url, allowed);

  if (!allowed())
    throw new RequestError('unavailable', 'Too many notifications. Try again in a minute.');

  const notice = masked(parseRequest(PushNoticeSchema, input, 'Send a title, body, path and tag.'));

  const relayed = {
    title: `${instance.name} · ${notice.title}`,
    body: notice.body,
    url: `${instance.url}${notice.path}`,
    tag: `${instance.url} ${notice.tag}`,
  };

  await Promise.all([
    sendToDevices(state, relayed, notice.path),
    sendToPhones(
      state,
      relayedMessage({ ...notice, title: relayed.title }, relayed.url, relayed.tag),
    ),
  ]);

  return true;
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
const registerPhone = async (state: PushState, input: ApnsRegister): Promise<ApnsRegistered> => {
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

  return { pushKey: phone.pushKey, ...(refused ? { attest: true as const } : {}) };
};

const unregisterPhone = (state: PushState, token: string) =>
  save(state, withoutPhones(state.config, new Set([token.toLowerCase()])));

// The app sends activity tokens without an environment; they share their own phone's.
const environmentOf = ({ config }: PushState, device: string, environment?: ApnsEnvironment) =>
  environment ??
  config.apnsDevices.find((phone) => phone.token === device)?.environment ??
  config.apnsDevices.at(-1)?.environment ??
  'production';

const phoneTokenOf = (
  state: PushState,
  { token, device, environment }: ApnsActivity | ApnsActivityStart,
): ApnsStartToken => ({
  token: token.toLowerCase(),
  device: device.toLowerCase(),
  environment: environmentOf(state, device.toLowerCase(), environment),
});

const replacing = (list: ApnsStartToken[], next: ApnsStartToken) =>
  [...list.filter((item) => item.token !== next.token && item.device !== next.device), next].slice(
    -MAX_DEVICES,
  );

const registerActivity = (state: PushState, input: ApnsActivity) =>
  readAgain(state, {
    ...state.config,
    activities: replacing(state.config.activities, phoneTokenOf(state, input)),
  });

const registerActivityStart = (state: PushState, input: ApnsActivityStart) =>
  readAgain(state, {
    ...state.config,
    activityStarts: replacing(state.config.activityStarts, phoneTokenOf(state, input)),
  });

const setApnsEnabled = async (state: PushState, enabled: boolean) => {
  const next = { ...state.config, apnsEnabled: enabled };

  if (enabled) await readAgain(state, next);
  else await save(state, next);

  return view(state);
};

/**
 * Phone notifications: this instance's notices go to the browsers that subscribed here, and, when
 * it's linked and doesn't lead, to the one that does, which sends them on to its own subscribers.
 */
export const createPushService = (options: PushOptions) => {
  const relayUrl = options.apnsRelayUrl?.trim();

  const state: PushState = {
    options,
    watch: createNoticeWatch(),
    presence: createPresence(),
    ...(relayUrl ? { relayUrl, apnsRelay: createApnsRelaySender(relayUrl, options.fetch) } : {}),
    activities: createActivitySync(),
    config: {
      devices: [],
      apnsEnabled: false,
      apnsDevices: [],
      activities: [],
      activityStarts: [],
    },
    relayLimits: new Map(),
    polling: false,
    listening: false,
  };

  let timer: ReturnType<typeof setInterval> | undefined;
  let closed = false;

  return {
    start: async () => {
      try {
        state.config = parsePushConfig(await options.row.read());
        await vapid(state);
        await poll(state);
      } catch (error) {
        state.startError =
          error instanceof Error ? error.message : 'Notifications could not start.';
        throw error;
      }

      // Closing while this was starting leaves nothing behind to poll a closed Harness.
      if (closed) return;

      timer = setInterval(() => poll(state), 5000);
      timer.unref?.();
    },
    close: () => {
      closed = true;
      clearInterval(timer);
    },
    settings: () => view(state),
    subscribe: (input: PushSubscribe) => subscribe(state, input),
    unsubscribe: (input: { endpoint?: string }) => unsubscribe(state, input),
    /** Stops sending to a browser or phone the owner removed in Settings. */
    removeDevice: (id: string) => removeDevice(state, id),
    /** Takes a phone's token and relay credential, and answers the key its alerts are sealed with. */
    registerPhone: (input: ApnsRegister) => registerPhone(state, input),
    unregisterPhone: (token: string) => unregisterPhone(state, token),
    /** A Live Activity's update token, which the conversation's changes are pushed to. */
    registerActivity: (input: ApnsActivity) => registerActivity(state, input),
    /** The token that lets a run that begins while the app is closed start its Live Activity. */
    registerActivityStart: (input: ApnsActivityStart) => registerActivityStart(state, input),
    setApnsEnabled: (enabled: boolean) => setApnsEnabled(state, enabled),
    /** What one open page is showing, which keeps notices about it, or all of them, off the phone. */
    presence: (report: PushPresence) => state.presence.report(report),
    /** Whether any open client currently has `target` in view. */
    viewing: (target: string) => state.presence.viewing().has(target),
    /** A notice of Visor's own, like another instance asking to link. */
    announce: (notice: PushNotice) => void notify(state, notice),
    /** A notice from a linked instance, sent on with its name and a link back to it. */
    relay: (sender: string, input: unknown) => relay(state, sender, input),
  };
};
