import { createHash } from 'node:crypto';

import { getLogger } from '@logtape/logtape';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { Instance } from '@visor/shared/link/instances';
import type { LinkedNow } from '@visor/shared/link/link';
import type { HeldReminders } from '@visor/shared/needs-you/needs-you-calendar';
import type { Needs } from '@visor/shared/needs-you/needs-you-rows';
import {
  APNS_ALERT_LIFETIME_S,
  PUSH_RELAY_PATH,
  PushClearedSchema,
  RelayedNoticeSchema,
  ShownNoticeSchema,
} from '@visor/shared/notifications/push';
import type {
  ApnsActivity,
  ApnsActivityStart,
  ApnsBackgroundContent,
  ApnsEnvironment,
  ApnsRegister,
  ApnsRegistered,
  PushCleared,
  PushDesk,
  PushDesktopAnswer,
  PushDeviceView,
  PushDismissed,
  PushNotice,
  PushPresence,
  PushSettingsView,
  ShownNotice,
} from '@visor/shared/notifications/push';
import { parseRequest, RequestError } from '@visor/shared/responses';
import { isRexNoticePath } from '@visor/shared/rex/rex';
import { maskSecrets } from '@visor/shared/secret-text';

import type { SecretRow } from '~/server/database/secret-rows';
import { PEER_CALL_MS } from '~/server/link/peer-call';
import { certificateError } from '~/server/link/tls-errors';
import { createRateLimit } from '~/server/runtime/rate-limit';

import { createActivitySync, linkedActivity } from './activities';
import { createApnsRelaySender } from './apns';
import type { ApnsResult } from './apns';
import { alertMessage, alertRequest, noticeConversation, relayedMessage } from './apns-alerts';
import type { Alert } from './apns-alerts';
import { deviceFrom, MAX_DEVICES, MAX_NOTICES, parsePushConfig } from './config';
import type { ApnsDevice, ApnsStartToken, PushConfig, PushSubscribe } from './config';
import { AWAY } from './desk';
import type { Desk, DeskLook } from './desk';
import { clearedBatches, createPushKey, sealBackground, signRuns } from './envelope';
import { createNoticeWatch, nextNotice } from './notices';
import { createPresence } from './presence';
import { createRenewals, renewalRequest } from './renewal';
import { createVapidKeys, sendPush } from './web-push';
import type { VapidKeys } from './web-push';

const logger = getLogger(['visor', 'push', 'service']);

type PushOptions = {
  row: SecretRow;
  dashboard: () => Promise<Dashboard>;
  /**
   * How many commits could have changed the dashboard. A poll with the same count as the last, and
   * no snooze ended since, has nothing new to tell.
   */
  commits?: () => number;
  quietChats: () => Promise<ReadonlySet<string>>;
  needs?: () => Promise<Pick<Needs, 'rows' | 'loading'>>;
  /** Whether Home Assistant's or Google's calendars are read, which change without a commit. */
  externalCalendars?: () => Promise<boolean>;
  instances: () => Promise<Instance[]>;
  link?: {
    forward: () =>
      | {
          url: string;
          headers: (path: string, body: string) => Record<string, string>;
          tls?: { ca: string[] };
        }
      | undefined;
    held?: () => HeldReminders;
    now?: () => Promise<LinkedNow>;
    desks?: () => Promise<{ instance: string; active: boolean; visor: boolean }[]>;
    desktops?: (notice: ShownNotice, except?: string) => Promise<string[]>;
    clearElsewhere?: (cleared: PushCleared, except?: string) => Promise<void>;
    self?: () => string | undefined;
  };
  desk?: Desk;
  fetch?: typeof fetch;
  apnsRelayUrl?: string;
};

type PushState = {
  options: PushOptions;
  watch: ReturnType<typeof createNoticeWatch>;
  presence: ReturnType<typeof createPresence>;
  relayUrl?: string;
  apnsRelay?: ReturnType<typeof createApnsRelaySender>;
  activities: ReturnType<typeof createActivitySync>;
  renewals: ReturnType<typeof createRenewals>;
  config: PushConfig;
  relayLimits: Map<string, () => boolean>;
  polling: boolean;
  listening: boolean;
  read?: { commits: number; held: string; linked: string; until: number };
  heard: Map<string, { entry: LinkedNow[number]; at: number }>;
  listeners: Set<NoticeListener>;
  startError?: string;
  badge?: number;
  quietTurn: Promise<void>;
};

export type NoticeListener = {
  desktop: boolean;
  show: (notice: ShownNotice) => boolean;
  withdraw: (ids: string[]) => void;
};

type DevicePayload = { title: string; body: string; url: string; tag: string };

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
  state.config.devices.length > 0 ||
  apnsAudience(state) ||
  state.listeners.size > 0 ||
  Boolean(state.options.link?.forward());

const save = async (state: PushState, next: PushConfig) => {
  state.config = next;
  await state.options.row.write(next);
};

const withoutPhones = (config: PushConfig, gone: ReadonlySet<string>): PushConfig => ({
  ...config,
  apnsDevices: config.apnsDevices.filter(({ token }) => !gone.has(token)),
  activities: config.activities.filter(({ device }) => !gone.has(device)),
  activityStarts: config.activityStarts.filter(({ device }) => !gone.has(device)),
});

type CredentialVerdict = { credential: string; refused: boolean };

const judged = (phone: ApnsDevice, verdict: CredentialVerdict | undefined): ApnsDevice => {
  if (verdict?.credential !== phone.relayCredential) return phone;

  if (verdict.refused) {
    return phone.credentialRefused ? phone : { ...phone, credentialRefused: true };
  }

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

  if (gone.size) {
    await save(state, {
      ...state.config,
      devices: state.config.devices.filter((device) => !gone.has(device.endpoint)),
    });
  }
};

const badgeNow = async ({ options }: PushState) => {
  try {
    const needs = await options.needs?.();

    return needs && !needs.loading ? needs.rows.length : undefined;
  } catch (error) {
    logger.debug('The app icon badge could not read Needs you: {error}', { error });

    return undefined;
  }
};

const sendToPhones = async (state: PushState, alert: Alert) => {
  const relay = apnsRelayOf(state);
  const phones = state.config.apnsDevices;

  if (!relay || !phones.length) return;

  const badge = await badgeNow(state);
  const counted = badge === undefined ? alert : { ...alert, content: { ...alert.content, badge } };
  const now = Date.now();

  const results = await Promise.all(
    phones.map((phone) => relay.send(alertRequest(counted, phone, now))),
  );

  state.badge = badge ?? state.badge;
  await settlePhones(state, phones, results);
};

const settlePhones = async (state: PushState, phones: ApnsDevice[], results: ApnsResult[]) => {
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

const askToRenew = async (state: PushState, now: number) => {
  const relay = apnsRelayOf(state);
  const phones = relay ? state.renewals.due(state.config.apnsDevices, now) : [];

  if (!relay || !phones.length) return;

  logger.info('Asking {phones} phones to renew their relay credential.', { phones: phones.length });

  for (const phone of phones) state.renewals.asked(phone, now);

  await settlePhones(
    state,
    phones,
    await Promise.all(phones.map((phone) => relay.send(renewalRequest(phone)))),
  );
};

const forward = async ({ options }: PushState, notice: PushNotice, told: boolean) => {
  const target = options.link?.forward();

  if (!target) return;

  const send = options.fetch ?? fetch;
  const body = JSON.stringify({ ...notice, ...(told ? { told } : {}) });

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

  if (failed) {
    logger.warning('A notification could not be forwarded to the leading instance: {reason}', {
      reason: failed,
    });
  }
};

// Every notice leaves Visor for a push service, the relay, Apple or another instance, so what
// looks like a secret in its words is masked on the way out.
const masked = <T extends { title: string; body: string }>(notice: T): T => ({
  ...notice,
  title: maskSecrets(notice.title),
  body: maskSecrets(notice.body),
});

const HERE = 'this Mac';

const deskHere = async ({ options }: PushState): Promise<DeskLook> =>
  (await options.desk?.()) ?? AWAY;

const linkedDesks = async ({ options }: PushState) => (await options.link?.desks?.()) ?? [];

const desktopHere = ({ listeners }: PushState) =>
  [...listeners].some((listener) => listener.desktop);

const leads = ({ options }: PushState) => !options.link?.forward();

// oxlint-disable-next-line visor/comments
// A Visor that leads hands notices on to the other Macs' desktop apps, so it reads its dashboard
// while any of them listens, even with nothing of its own to send to.
const hears = async (state: PushState) =>
  audience(state) || (leads(state) && (await linkedDesks(state)).some((desk) => desk.visor));

const showHere = ({ listeners }: PushState, notice: ShownNotice) => {
  let taken = false;

  for (const listener of listeners) if (listener.show(notice) && listener.desktop) taken = true;

  return taken;
};

type Told = { where: string; teller: 'Visor' | 'Rex' };

type Sender = { url: string; name: string; told: boolean };

// oxlint-disable-next-line visor/comments
// The phone waits only for a Mac that took the notice while the owner was at it: this Mac's
// desktop app, the sender's (it says so as it forwards), or one the leader handed it to and that
// answered in time. Rex tells the owner only about panes on its own Mac, and never through Visor.
const whoTells = async (
  state: PushState,
  notice: ShownNotice,
  sender?: Sender,
): Promise<Told | undefined> => {
  const here = await deskHere(state);

  if (isRexNoticePath(notice.path)) {
    return !sender && here.active && here.rex ? { where: HERE, teller: 'Rex' } : undefined;
  }

  const shown = showHere(state, notice);

  const there = leads(state)
    ? ((await state.options.link?.desktops?.(notice, sender?.url)) ?? [])
    : [];

  if (here.active && shown) return { where: HERE, teller: 'Visor' };

  if (sender?.told) return { where: sender.name, teller: 'Visor' };

  return there[0] ? { where: there[0], teller: 'Visor' } : undefined;
};

const heldAtDesk = async (state: PushState, notice: ShownNotice, sender?: Sender) => {
  const told = await whoTells(state, notice, sender);

  if (told) {
    logger.info(
      'A notification for {path} was held back: the owner is at {where}, where {teller} will tell them.',
      { path: notice.path, ...told },
    );
  }

  return told;
};

const atDesk = async (state: PushState) =>
  (await deskHere(state)).active
    ? HERE
    : (await linkedDesks(state)).find((desk) => desk.active)?.instance;

const selfOf = ({ options }: PushState) => options.link?.self?.() ?? '';

type NoticeRef = PushCleared['notices'][number];

// oxlint-disable-next-line visor/comments
// Each Visor names a notice by its tag when it's its own, and by where it came from and its tag
// when a linked one sent it, as its phones, browsers and desktop app all show it.
const localId = (state: PushState, { origin, tag }: NoticeRef) =>
  origin === selfOf(state) ? tag : `${origin} ${tag}`;

const LINKED_ID = /^(\S+) ([\s\S]+)$/;

const refOf = async (state: PushState, id: string): Promise<NoticeRef> => {
  const [, origin, tag] = LINKED_ID.exec(id) ?? [];
  const linked = (await state.options.instances()).some((instance) => instance.url === origin);

  return origin && tag && linked ? { origin, tag } : { origin: selfOf(state), tag: id };
};

const CLEARED_KEEP_MS = 24 * 60 * 60_000;

// oxlint-disable-next-line visor/comments
// Kept with the push settings, so a notice shown before a restart still clears when it's handled,
// and a phone coming to the front still hears what was cleared before it.
const remember = async (state: PushState, ids: string[], now: number) => {
  const gone = new Set(ids);

  await save(state, {
    ...state.config,
    noticesShown: state.config.noticesShown.filter((id) => !gone.has(id)),
    noticesCleared: [
      ...state.config.noticesCleared.filter(
        (item) => !gone.has(item.id) && now - item.at <= CLEARED_KEEP_MS,
      ),
      ...ids.map((id) => ({ id, at: now })),
    ].slice(-MAX_NOTICES),
  });
};

const showing = async (state: PushState, tags: string[]) => {
  const fresh = tags.filter((tag) => !state.config.noticesShown.includes(tag));

  if (!fresh.length) return;

  await save(state, {
    ...state.config,
    noticesShown: [...state.config.noticesShown, ...fresh].slice(-MAX_NOTICES),
  });
};

type ClearedBy = { instance?: string; device?: string };

// oxlint-disable-next-line visor/comments
// A silent push the phone wakes for, sealed like an alert since the ids name chats and tickets; a
// phone that said it dismissed them hears nothing back. iOS may hold silent pushes back, so the app
// also asks what was cleared as it comes to the front.
const quietPhones = async (
  state: PushState,
  batches: Omit<ApnsBackgroundContent, 'exp'>[],
  to: (phone: ApnsDevice) => boolean,
) => {
  const relay = apnsRelayOf(state);
  const phones = state.config.apnsDevices.filter(to);

  if (!relay || !phones.length) return;

  const exp = Math.floor(Date.now() / 1000) + APNS_ALERT_LIFETIME_S;

  const results = await Promise.all(
    phones.map(async (phone) => {
      const sent = await Promise.all(
        batches.map((content) =>
          relay.send({
            type: 'background',
            token: phone.token,
            environment: phone.environment,
            credential: phone.relayCredential,
            enc: sealBackground({ ...content, exp }, phone.pushKey),
          }),
        ),
      );

      return sent.find((result) => result !== 'sent') ?? 'sent';
    }),
  );

  await settlePhones(state, phones, results);
};

const inTurn = (state: PushState, work: () => Promise<void>) => {
  const next = state.quietTurn.then(work);

  state.quietTurn = next.catch(() => undefined);

  return next;
};

const hasPhones = (state: PushState) =>
  Boolean(apnsRelayOf(state)) && state.config.apnsDevices.length > 0;

// oxlint-disable-next-line visor/comments
// The count rides on the cleared push; the phone that dismissed hears nothing back, so it gets the
// count alone, and only when it moved.
const clearPhones = (state: PushState, ids: string[], except?: string) =>
  inTurn(state, async () => {
    if (!hasPhones(state)) return;

    const badge = await badgeNow(state);
    const moved = badge !== undefined && badge !== state.badge;
    const dismissing = except?.toLowerCase();

    state.badge = badge ?? state.badge;

    await Promise.all([
      quietPhones(
        state,
        clearedBatches(ids).map((cleared, index) =>
          index === 0 && badge !== undefined ? { cleared, badge } : { cleared },
        ),
        ({ token }) => token !== dismissing,
      ),
      moved && dismissing
        ? quietPhones(state, [{ badge }], ({ token }) => token === dismissing)
        : undefined,
    ]);
  });

// oxlint-disable-next-line visor/comments
// iOS keeps the count the last push carried, so a change nothing else brings goes as a silent push.
const syncBadge = (state: PushState) =>
  inTurn(state, async () => {
    if (!hasPhones(state)) return;

    const badge = await badgeNow(state);

    if (badge === undefined || badge === state.badge) return;

    state.badge = badge;
    await quietPhones(state, [{ badge }], () => true);
  });

// oxlint-disable-next-line visor/comments
// The one place a notice ends: it closes on every page here, and goes on to the other instances,
// which close it on theirs, so dismissing it anywhere dismisses it everywhere.
const clear = async (state: PushState, notices: NoticeRef[], by: ClearedBy = {}) => {
  if (!notices.length) return;

  const ids = notices.map((notice) => localId(state, notice));

  await remember(state, ids, Date.now());

  for (const listener of state.listeners) listener.withdraw(ids);

  void state.options.link?.clearElsewhere?.({ notices }, by.instance);
  void clearPhones(state, ids, by.device);
  logger.info('{count} notifications were cleared.', { count: ids.length, ...by });
};

const clearStale = (state: PushState, live: ReadonlySet<string>) => {
  const self = selfOf(state);

  return clear(
    state,
    state.config.noticesShown.flatMap((tag) => (live.has(tag) ? [] : [{ origin: self, tag }])),
  );
};

const dismissed = async (state: PushState, { ids, device }: PushDismissed) =>
  clear(state, await Promise.all(ids.map((id) => refOf(state, id))), device ? { device } : {});

const notify = async (state: PushState, said: PushNotice, dashboard?: Dashboard) => {
  if (!(await hears(state))) return;

  const notice = masked(said);
  const told = await heldAtDesk(state, notice);

  // oxlint-disable-next-line visor/comments
  // The instance that leads still hears of it, to hand it on to the other Macs' desktop apps.
  if (told) {
    if (told.teller === 'Visor') await forward(state, notice, true);

    return;
  }

  logger.info('Sending a notification for {path} to {browsers} browsers and {phones} phones.', {
    path: notice.path,
    browsers: state.config.devices.length,
    phones: apnsRelayOf(state) ? state.config.apnsDevices.length : 0,
    forwarded: Boolean(state.options.link?.forward()),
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

// oxlint-disable-next-line visor/comments
// A run that began while the owner was at a Mac starts its Live Activity once they leave, which
// this often is soon enough.
const DESK_RECHECK_MS = 30_000;

// oxlint-disable-next-line visor/comments
// Live Activities follow their conversations even while the owner has them open, so one is there
// once the app closes; only a start, which alerts, waits for the owner to be away from the desk.
type Looked = { dashboard: Dashboard; linked: LinkedNow; now: number; quiet: ReadonlySet<string> };

const syncActivities = async (state: PushState, { dashboard, linked, now, quiet }: Looked) => {
  const relay = apnsRelayOf(state);

  // It looks even with no activity yet, to know when each run began for one registered later.
  if (!relay) return;

  const before = state.config;
  const verdicts = new Map<string, CredentialVerdict>();
  const desk = await atDesk(state);

  const { activities, starts, holding } = await state.activities.sync({
    dashboard,
    linked,
    now,
    activities: before.activities,
    starts: before.activityStarts,
    quiet,
    ...(desk ? { desk } : {}),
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
        collapseId: message.collapseId,
        payload: {
          aps: {
            ...message.payload.aps,
            'content-state': signRuns(message.payload.aps['content-state'], phone.pushKey),
          },
        },
      });

      // In another environment than its phone's, the credential can't have been for it.
      if (
        activity.environment === phone.environment &&
        (result === 'refused' || result === 'sent')
      ) {
        verdicts.set(phone.token, {
          credential: phone.relayCredential,
          refused: result === 'refused',
        });
      }

      return result === 'refused' ? 'failed' : result;
    },
  });

  await noteCredentials(state, verdicts);

  if (holding && state.read) {
    state.read = { ...state.read, until: Math.min(state.read.until, now + DESK_RECHECK_MS) };
  }

  const dropped = new Set(
    [...before.activities, ...before.activityStarts].flatMap(({ token }) =>
      [...activities, ...starts].some((kept) => kept.token === token) ? [] : [token],
    ),
  );

  // Tokens registered while the pushes were out stay.
  if (dropped.size) {
    await save(state, {
      ...state.config,
      activities: state.config.activities.filter(({ token }) => !dropped.has(token)),
      activityStarts: state.config.activityStarts.filter(({ token }) => !dropped.has(token)),
    });
  }
};

const linkedActivities = async (state: PushState, dashboard: Dashboard) => {
  const now = Date.now();
  const quiet = await state.options.quietChats();

  return new Map(
    conversationsOf(dashboard).flatMap((ticket) => {
      const activity = linkedActivity(ticket, now, quiet.has(ticket.key));

      return activity ? [[ticket.key, activity] as const] : [];
    }),
  );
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

const heldNow = ({ options }: PushState) => JSON.stringify(options.link?.held?.() ?? {});

// oxlint-disable-next-line visor/comments
// A linked instance that misses one brief call usually answers the next, so what it last said
// stands in for a while rather than ending its runs in the activity and starting them again.
const LINKED_HOLD_MS = 2 * 60_000;

const holding = (state: PushState, linked: LinkedNow, now: number): LinkedNow => {
  for (const url of state.heard.keys()) {
    if (!linked.some(({ instance }) => instance.url === url)) state.heard.delete(url);
  }

  return linked.map((entry) => {
    const last = state.heard.get(entry.instance.url);

    if (!entry.error) {
      state.heard.set(entry.instance.url, { entry, at: now });

      return entry;
    }

    return last && now - last.at < LINKED_HOLD_MS ? last.entry : entry;
  });
};

const linkedNow = async (state: PushState): Promise<LinkedNow> => {
  const { activities, activityStarts } = state.config;
  const keeps = Boolean(apnsRelayOf(state)) && activities.length + activityStarts.length > 0;
  const linked = (keeps && (await state.options.link?.now?.())) || [];

  return holding(state, linked, Date.now());
};

const unchanged = (state: PushState, commits: number, linked: string) =>
  state.listening &&
  state.read !== undefined &&
  state.read.commits === commits &&
  state.read.held === heldNow(state) &&
  state.read.linked === linked &&
  Date.now() < state.read.until;

const poll = async (state: PushState) => {
  if (state.polling) return;

  state.polling = true;

  if (!(await hears(state).catch(() => false))) {
    state.listening = false;
    state.polling = false;

    return;
  }

  const held = heldNow(state);

  try {
    await askToRenew(state, Date.now());

    const commits = state.options.commits?.();
    const linked = await linkedNow(state);
    const looked = JSON.stringify(linked);

    if (commits !== undefined && unchanged(state, commits, looked)) return;

    state.read = undefined;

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

    if (commits !== undefined) {
      state.read = { commits, held, linked: looked, until: readAgainAt(dashboard, now, external) };
    }

    // Forwarding starts whenever a link forms, so the first poll with someone listening takes stock.
    if (state.listening) {
      await showing(
        state,
        notices.map((notice) => notice.tag),
      );
      await Promise.all(notices.map((notice) => notify(state, notice, dashboard)));
    }

    await clearStale(state, state.watch.live());

    await syncActivities(state, { dashboard, linked, now, quiet });

    await syncBadge(state);

    state.listening = true;
  } catch (error) {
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

  if (!allowed()) {
    throw new RequestError('unavailable', 'Too many notifications. Try again in a minute.');
  }

  const { told, ...notice } = masked(
    parseRequest(RelayedNoticeSchema, input, 'Send a title, body, path and tag.'),
  );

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

  return {
    pushKey: phone.pushKey,
    device: deviceId(token),
    ...(refused ? { attest: true as const } : {}),
  };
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

// oxlint-disable-next-line visor/comments
// What the pages, phones and other Macs say of notices: what's open, what they took, what they
// dismissed, and what a linked instance cleared or hands on.
const pagesAndMacs = (state: PushState) => ({
  presence: (report: PushPresence) => {
    const before = [...state.presence.viewing()].join(' ');

    state.presence.report(report);

    // oxlint-disable-next-line visor/comments
    // Opening what a notice is about clears it, which only a fresh read of the dashboard sees.
    if ([...state.presence.viewing()].join(' ') !== before) state.read = undefined;
  },
  dismissed: (input: PushDismissed) => dismissed(state, input),
  clearedLinked: (caller: string, input: unknown) =>
    clear(
      state,
      parseRequest(PushClearedSchema, input, 'Send the notices that were cleared.').notices,
      { instance: caller },
    ),
  cleared: () =>
    state.config.noticesCleared.flatMap(({ id, at }) =>
      Date.now() - at <= CLEARED_KEEP_MS ? [id] : [],
    ),
  listen: (listener: NoticeListener) => {
    state.listeners.add(listener);

    return () => {
      state.listeners.delete(listener);
    };
  },
  viewing: (target: string) => state.presence.viewing().has(target),
  desk: async (): Promise<PushDesk> => ({
    active: (await deskHere(state)).active,
    visor: desktopHere(state),
  }),
  showLinked: async (input: unknown): Promise<PushDesktopAnswer> => {
    const notice = parseRequest(ShownNoticeSchema, input, 'Send a notice and where it came from.');

    if (!notice.instance || isRexNoticePath(notice.path)) return { told: false };

    const shown = showHere(state, masked(notice));

    return { told: shown && (await deskHere(state)).active };
  },
});

export const createPushService = (options: PushOptions) => {
  const relayUrl = options.apnsRelayUrl?.trim();

  const state: PushState = {
    options,
    watch: createNoticeWatch(),
    presence: createPresence(),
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
    quietTurn: Promise.resolve(),
    heard: new Map(),
    listeners: new Set(),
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
    registerPhone: (input: ApnsRegister) => registerPhone(state, input),
    unregisterPhone: (token: string) => unregisterPhone(state, token),
    registerActivity: (input: ApnsActivity) => registerActivity(state, input),
    registerActivityStart: (input: ApnsActivityStart) => registerActivityStart(state, input),
    setApnsEnabled: (enabled: boolean) => setApnsEnabled(state, enabled),
    ...pagesAndMacs(state),
    announce: (notice: PushNotice) => notify(state, notice),
    relay: (sender: string, input: unknown) => relay(state, sender, input),
    linkedActivities: (dashboard: Dashboard) => linkedActivities(state, dashboard),
  };
};
