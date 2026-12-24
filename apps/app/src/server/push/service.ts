import { getLogger } from '@logtape/logtape';
import type { Dashboard } from '@visor/shared/home/dashboard';
import {
  PushClearedSchema,
  RelayedNoticeSchema,
  ShownNoticeSchema,
} from '@visor/shared/notifications/push';
import type {
  ApnsActivity,
  ApnsRegister,
  PushCleared,
  PushDesk,
  PushDesktopAnswer,
  PushDismissed,
  PushNotice,
  PushPresence,
  RelayedNotice,
  ShownNotice,
} from '@visor/shared/notifications/push';
import { parseRequest, RequestError } from '@visor/shared/responses';
import { isRexNoticePath } from '@visor/shared/rex/rex';
import { maskSecrets } from '@visor/shared/secret-text';

import { createRateLimit } from '~/server/runtime/rate-limit';
import { createSerial } from '~/server/runtime/serialize';

import { createActivitySync } from './activity-sync';
import { createApnsRelaySender } from './apns';
import { alertMessage, noticeConversation, relayedMessage } from './apns-alerts';
import { clear, cleared, clearStale, dismissed, showing } from './clearing';
import { parsePushConfig, withoutDevices } from './config';
import type { PushSubscribe } from './config';
import {
  registerActivity,
  registerActivityStart,
  registerPhone,
  removeDevice,
  sendToDevices,
  setApnsEnabled,
  subscribe,
  unregisterPhone,
  unsubscribe,
  vapid,
  view,
} from './devices';
import { linkedActivities, linkedNow, syncActivities } from './live-activities';
import type { Looked } from './live-activities';
import { createNoticeWatch, heldReminderIds, nextNotice } from './notices';
import { askToRenew, sendToPhones, syncBadge } from './phones';
import { createPresence } from './presence';
import { createRenewals } from './renewal';
import { apnsRelayOf, save } from './state';
import type { NoticeListener, PushOptions, PushState } from './state';
import { deskHere, desktopHere, hears, heldAtDesk, showHere } from './telling';

const logger = getLogger(['visor', 'push', 'service']);

const RELAYED_PER_MINUTE = 30;

const forward = ({ options }: PushState, notice: PushNotice, told: boolean) =>
  options.link.forwardNotice({ ...notice, ...(told ? { told } : {}) });

// Every notice leaves Visor for a push service, the relay, Apple or another instance, so what
// looks like a secret in its words is masked on the way out.
const masked = <T extends { title: string; body: string }>(notice: T): T => ({
  ...notice,
  title: maskSecrets(notice.title),
  body: maskSecrets(notice.body),
});

const notify = async (state: PushState, said: PushNotice, dashboard?: Dashboard) => {
  if (!(await hears(state))) return;

  const notice = masked(said);
  const told = await heldAtDesk(state, notice);

  if (told) {
    if (told.teller === 'Visor') await forward(state, notice, true);

    return;
  }

  logger.info('Sending a notification for {path} to {browsers} browsers and {phones} phones.', {
    path: notice.path,
    browsers: state.config.devices.length,
    phones: apnsRelayOf(state) ? state.config.apnsDevices.length : 0,
    forwarded: Boolean(state.options.link.forward()),
  });

  await Promise.allSettled([
    sendToDevices(state, { ...notice, url: notice.path }, notice.path),
    sendToPhones(
      state,
      alertMessage(notice, dashboard && noticeConversation(dashboard, notice.path)),
    ),
    forward(state, notice, false),
  ]);
};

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

const heldNow = ({ options }: PushState) => JSON.stringify(options.link.held());

const unchanged = (state: PushState, commits: number, looked: string) =>
  state.listening &&
  state.read !== undefined &&
  state.read.commits === commits &&
  state.read.held === heldNow(state) &&
  state.read.looked === looked &&
  Date.now() < state.read.until;

const askLeaderOnceDue = (state: PushState, dashboard: Dashboard, now: number) => {
  const due = heldReminderIds(dashboard, now);
  const fresh = due.some((id) => !state.leaderAsked.has(id));

  state.leaderAsked = new Set(due);

  if (!fresh || dashboard.reminderNotices?.held?.away) return;

  void state.options.link.askLeader().catch((error: unknown) => {
    logger.warning('The leading instance could not be asked about a reminder: {error}', { error });
  });
};

const readAndTell = async (
  state: PushState,
  {
    commits,
    held,
    looked,
    linked,
    agents,
  }: Pick<Looked, 'linked' | 'agents'> & {
    commits: number;
    held: string;
    looked: string;
  },
) => {
  state.read = undefined;

  const [dashboard, quiet, external] = await Promise.all([
    state.options.dashboard(),
    state.options.quietChats(),
    state.options.externalCalendars(),
  ]);

  // One time for both, so a snooze ending between two looks at the clock is neither still quiet
  // nor already over, which would leave nothing to read the dashboard again for it.
  const now = Date.now();

  askLeaderOnceDue(state, dashboard, now);

  // What the owner has in view is taken as seen, so it never comes back as a notice later.
  const seen = new Set([...quiet, ...state.presence.viewing()]);
  const notices = state.watch(dashboard, seen, now);

  state.read = { commits, held, looked, until: readAgainAt(dashboard, now, external) };

  // Forwarding starts whenever a link forms, so the first poll with someone listening takes stock.
  if (state.listening) {
    await showing(
      state,
      notices.map((notice) => notice.tag),
    );
    await Promise.all(notices.map((notice) => notify(state, notice, dashboard)));
  }

  await clearStale(state, state.watch.live());

  await syncActivities(state, { dashboard, linked, agents, now, quiet });

  await syncBadge(state);

  state.listening = true;
};

const poll = async (state: PushState) => {
  if (state.polling) return;

  state.polling = true;

  const listening = await hears(state).catch((error: unknown) => {
    logger.warning('Notifications could not tell who listens: {error}', { error });

    return false;
  });

  if (!listening) {
    state.listening = false;
    state.polling = false;

    return;
  }

  const held = heldNow(state);

  try {
    await askToRenew(state, Date.now());

    const commits = state.options.commits();
    const linked = await linkedNow(state);
    const agents = state.options.agentPanes();
    const looked = JSON.stringify([linked, agents]);

    if (unchanged(state, commits, looked)) return;

    await readAndTell(state, { commits, held, looked, linked, agents });
  } catch (error) {
    logger.warning('Notifications could not read the dashboard: {error}', { error });
  } finally {
    state.polling = false;
  }
};

export const parseRelayedNotice = (input: unknown) =>
  parseRequest(RelayedNoticeSchema, input, 'Send a title, body, path and tag.');

export const parsePushCleared = (input: unknown) =>
  parseRequest(PushClearedSchema, input, 'Send the notices that were cleared.');

export const parseShownNotice = (input: unknown) =>
  parseRequest(ShownNoticeSchema, input, 'Send a notice and where it came from.');

const relay = async (state: PushState, url: string, sent: RelayedNotice) => {
  const instance = (await state.options.instances()).find((item) => item.url === url);

  if (!instance) return false;

  const allowed = state.relayLimits.get(instance.url) ?? createRateLimit(RELAYED_PER_MINUTE);

  state.relayLimits.set(instance.url, allowed);

  if (!allowed()) {
    throw new RequestError('unavailable', 'Too many notifications. Try again in a minute.');
  }

  const { told, ...notice } = masked(sent);

  const sender = { url: instance.url, name: instance.name, told: told === true };

  if (
    await heldAtDesk(state, { ...notice, instance: { url: sender.url, name: sender.name } }, sender)
  ) {
    return true;
  }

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

const reportPresence = (state: PushState, report: PushPresence) => {
  const before = [...state.presence.viewing()].join(' ');

  state.presence.report(report);

  if ([...state.presence.viewing()].join(' ') !== before) state.read = undefined;
};

const forgetTerminal = (state: PushState, page: string) => {
  const reconnected = [...state.listeners].some(({ terminal }) => terminal === page);

  if (!reconnected) reportPresence(state, { page });
};

const pagesAndMacs = (state: PushState) => ({
  presence: (report: PushPresence) => {
    for (const listener of state.listeners) {
      if (listener.terminal === report.page) listener.reportsFocus = true;
    }

    reportPresence(state, report);
  },
  dismissed: (input: PushDismissed) => dismissed(state, input),
  clearedLinked: (caller: string, { notices }: PushCleared) =>
    clear(state, notices, { instance: caller }),
  cleared: () => cleared(state),
  listen: (listener: NoticeListener) => {
    state.listeners.add(listener);

    return () => {
      state.listeners.delete(listener);

      if (listener.terminal) forgetTerminal(state, listener.terminal);
    };
  },
  viewing: (target: string) => state.presence.viewing().has(target),
  desk: async (): Promise<PushDesk> => ({
    active: (await deskHere(state)).active,
    visor: desktopHere(state),
  }),
  showLinked: async (notice: ShownNotice): Promise<PushDesktopAnswer> => {
    if (!notice.instance || isRexNoticePath(notice.path)) return { told: false };

    const shown = showHere(state, masked(notice));

    return { told: shown.desktop && (await deskHere(state)).active };
  },
});

const initialState = (options: PushOptions): PushState => {
  const relayUrl = options.apnsRelayUrl?.trim();

  return {
    options,
    watch: createNoticeWatch(),
    presence: createPresence(),
    leaderAsked: new Set(),
    ...(relayUrl ? { relayUrl, apnsRelay: createApnsRelaySender(relayUrl, options.fetch) } : {}),
    activities: createActivitySync(),
    renewals: createRenewals(),
    config: {
      devices: [],
      apnsEnabled: false,
      apnsDevices: [],
      activities: [],
      activityStarts: [],
      noticesShown: [],
      noticesCleared: [],
    },
    relayLimits: new Map(),
    quietTurn: createSerial(),
    heard: new Map(),
    listeners: new Set(),
    polling: false,
    listening: false,
  };
};

export const createPushService = (options: PushOptions) => {
  const state = initialState(options);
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

      const tick = () => poll(state);

      timer = setInterval(tick as () => void, 5000);
      timer.unref?.();
    },
    close: () => {
      closed = true;
      clearInterval(timer);
    },
    settings: () => view(state),
    subscribe: (input: PushSubscribe) => subscribe(state, input),
    unsubscribe: (input: { endpoint?: string }) => unsubscribe(state, input),
    removeDevice: (id: string) => removeDevice(state, id),
    /** A device that is still signed in registers again by itself. */
    forgetDevices: () => save(state, withoutDevices(state.config)),
    registerPhone: (input: ApnsRegister) => registerPhone(state, input),
    unregisterPhone: (token: string) => unregisterPhone(state, token),
    registerActivity: (input: ApnsActivity) => registerActivity(state, input),
    registerActivityStart: (input: ApnsActivity) => registerActivityStart(state, input),
    setApnsEnabled: (enabled: boolean) => setApnsEnabled(state, enabled),
    ...pagesAndMacs(state),
    announce: (notice: PushNotice) => notify(state, notice),
    relay: (sender: string, notice: RelayedNotice) => relay(state, sender, notice),
    linkedActivities: (dashboard: Dashboard) => linkedActivities(state, dashboard),
  };
};
