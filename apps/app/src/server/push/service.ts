import { getLogger } from '@logtape/logtape';
import type { Dashboard } from '@visor/shared/dashboard';
import type { Instance } from '@visor/shared/instances';
import type { HeldReminders } from '@visor/shared/needs-you-calendar';
import {
  PUSH_RELAY_PATH,
  type PushNotice,
  PushNoticeSchema,
  type PushPresence,
  type PushSettingsView,
} from '@visor/shared/push';
import { parseRequest } from '@visor/shared/responses';

import type { SecretRow } from '@/server/database/secret-rows';
import { certificateError } from '@/server/link/tls-errors';

import {
  deviceFrom,
  MAX_DEVICES,
  parsePushConfig,
  type PushConfig,
  type PushSubscribe,
} from './config';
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
      { url: string; headers: Record<string, string>; tls?: { ca: string[] } } | undefined;
    sender: (headers: Headers) => string | undefined;
    /**
     * Synced reminders this instance leaves to the leader. The dashboard carries them; a change
     * here, as when another instance is made lead, reads it again.
     */
    held?: () => HeldReminders;
  };
  /** The push services and other instances; tests pass a fake. */
  fetch?: typeof fetch;
};

type PushState = {
  options: PushOptions;
  watch: ReturnType<typeof createNoticeWatch>;
  presence: ReturnType<typeof createPresence>;
  config: PushConfig;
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

const audience = ({ config, options }: PushState) =>
  config.devices.length > 0 || Boolean(options.link?.forward());

const save = async (state: PushState, next: PushConfig) => {
  state.config = next;
  await state.options.row.write(next);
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

const view = ({ config, options, startError }: PushState): PushSettingsView => {
  const forward = options.link?.forward()?.url;

  return {
    publicKey: config.vapid?.publicKey ?? '',
    devices: config.devices.length,
    ...(forward ? { forward } : {}),
    ...(startError ? { error: startError } : {}),
  };
};

const sendToDevices = async (state: PushState, payload: DevicePayload) => {
  const keys = state.config.vapid;
  const devices = state.config.devices;

  if (!keys || !devices.length) return;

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

// A linked instance sends its notices to the one that leads, which sends them to its devices.
const forward = async ({ options }: PushState, notice: PushNotice) => {
  const target = options.link?.forward();

  if (!target) return;

  const send = options.fetch ?? fetch;

  const failed = await send(`${target.url}${PUSH_RELAY_PATH}`, {
    ...(target.tls ? { tls: target.tls } : {}),
    method: 'POST',
    headers: { ...target.headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(notice),
    // Signed with the link key, so it goes only where it was meant to.
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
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

const notify = (state: PushState, notice: PushNotice) =>
  Promise.allSettled([
    sendToDevices(state, { ...notice, url: notice.path }),
    forward(state, notice),
  ]);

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

  // Nobody to tell, so no dashboard to build.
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
    const notices = state.watch(dashboard, new Set([...quiet, ...state.presence.viewing()]), now);

    if (commits !== undefined)
      state.read = { commits, held, until: readAgainAt(dashboard, now, external) };

    // Forwarding starts whenever a link forms, so the first poll with someone listening takes stock.
    // While this instance's desktop app is in front, the owner's at it, so nothing goes to a phone.
    if (state.listening && !state.presence.desktopFocused())
      await Promise.all(notices.map((notice) => notify(state, notice)));

    state.listening = true;
  } catch (error) {
    // The next poll tries again; notifications never interrupt the app.
    logger.warning('Notifications could not read the dashboard: {error}', { error });
  } finally {
    state.polling = false;
  }
};

const subscribe = async (state: PushState, input: PushSubscribe) => {
  const device = deviceFrom(input);
  const others = state.config.devices.filter((item) => item.endpoint !== device.endpoint);

  await takeStock(state).catch(() => {
    // A new subscription can still be saved when the initial dashboard read fails.
  });
  await save(state, { ...state.config, devices: [...others, device].slice(-MAX_DEVICES) });

  return view(state);
};

const unsubscribe = async (state: PushState, { endpoint }: { endpoint?: string }) => {
  await save(state, {
    ...state.config,
    devices: state.config.devices.filter((item) => item.endpoint !== endpoint),
  });

  return view(state);
};

const relay = async (state: PushState, headers: Headers, input: unknown) => {
  const url = state.options.link?.sender(headers);
  const instance = (await state.options.instances()).find((item) => item.url === url);

  if (!instance) return false;

  // Read only once the sender is known to be linked.
  const notice = parseRequest(PushNoticeSchema, input, 'Send a title, body, path and tag.');

  await sendToDevices(state, {
    title: `${instance.name} · ${notice.title}`,
    body: notice.body,
    url: `${instance.url}${notice.path}`,
    tag: `${instance.url} ${notice.tag}`,
  });

  return true;
};

/**
 * Phone notifications: this instance's notices go to the browsers that subscribed here, and, when
 * it's linked and doesn't lead, to the one that does, which sends them on to its own subscribers.
 */
export const createPushService = (options: PushOptions) => {
  const state: PushState = {
    options,
    watch: createNoticeWatch(),
    presence: createPresence(),
    config: { devices: [] },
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
    /** What one open page is showing, which keeps notices about it, or all of them, off the phone. */
    presence: (report: PushPresence) => state.presence.report(report),
    /** A notice of Visor's own, like another instance asking to link. */
    announce: (notice: PushNotice) => void notify(state, notice),
    /** A notice from a linked instance, sent on with its name and a link back to it. */
    relay: (headers: Headers, input: unknown) => relay(state, headers, input),
  };
};
