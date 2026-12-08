import { getLogger } from '@logtape/logtape';
import type { CalendarView } from '@visor/shared/calendar/calendar-view';
import { ARCHIVED_KEYS_MAX } from '@visor/shared/chats/archive';
import {
  FRAME_ALBUMS_MAX,
  FRAME_LIMITS,
  FRAME_RECENT_PHOTOS_NAME,
} from '@visor/shared/frame/frame';
import type {
  FrameAlbum,
  FrameBrightness,
  FrameCallResult,
  FrameChat,
  FrameEntityCatalog,
  FrameForecast,
  FrameHistory,
  FrameHome,
  FrameHomeCall,
  FrameListening,
  FramePhotoChoice,
  FramePhotoChoices,
  FramePhotos,
  FramePhotoSource,
  FrameSettingsUpdate,
  FrameSettingsView,
  FrameTheme,
  FrameVoice,
  FrameWeather,
} from '@visor/shared/frame/frame';
import type { FrameAuthorities } from '@visor/shared/frame/frame-authorities';
import type { FrameCameraChange, FrameRing } from '@visor/shared/frame/frame-camera';
import type {
  FrameMediaQueue,
  FrameSensorDays,
  FrameSensorHistory,
} from '@visor/shared/frame/frame-devices';
import type { FrameIconName } from '@visor/shared/frame/frame-icons';
import { NO_FRAME_SERVERS } from '@visor/shared/frame/frame-servers';
import type { FrameServers } from '@visor/shared/frame/frame-servers';
import type { FrameVacuumMap, FrameVacuumUpkeep } from '@visor/shared/frame/frame-vacuum';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { LinkMember } from '@visor/shared/link/link';
import { dayOf, dayStart } from '@visor/shared/needs-you/needs-you-calendar';
import { RequestError, WorkflowControlError } from '@visor/shared/responses';
import type { Message, Ticket } from '@visor/shared/types';

import { createPromiseCache, within } from '~/server/cache/promises';
import { aroundToday } from '~/server/calendar/sources';
import { clip } from '~/server/chats/text';
import type { SecretRows } from '~/server/database/secret-rows';
import { createAnswerCache } from '~/server/needs/answers';
import type { LinkedNeedsNow } from '~/server/needs/linked-needs';

import { createFrameActions } from './actions';
import type { FrameOperations } from './actions';
import { createFrameAppFile } from './app-file';
import { createFrameAppUpdates } from './app-update';
import type { FrameAppUpdates } from './app-update';
import { authorityFingerprint, frameTrust } from './authorities';
import type { FrameAuthoritiesSource } from './authorities';
import { badgeOf } from './badge';
import { buildFrameCalendar, frameCalendarRequest } from './calendar';
import type { FrameCalendarReader } from './calendar';
import { cameraCards, createFrameCameras } from './camera';
import type { CameraCard, FrameCameraEventsSource, FrameCameraSource } from './camera';
import { readFrameChat } from './chat';
import { createFrameHub } from './hub';
import type { FrameSources } from './hub';
import { createFramePairings } from './pairing';
import type { FrameLan } from './pairing';
import { createFramePresence } from './presence';
import type { FramePresence } from './presence';
import { createFrameSettings } from './settings';
import type { FrameSettingsStore } from './settings';
import {
  buildToday,
  frameChat,
  frameNeeds,
  isLinkedChatKey,
  linkedChatOf,
  unlistedTodoLinks,
} from './today';

const logger = getLogger(['visor', 'frame']);

const logSettingsReadFailure = (error: unknown) => {
  logger.warning('Initial frame settings could not be read: {error}', { error });
};

export type FrameHomeSource = {
  snapshot: () => FrameHome;
  subscribe: (listener: () => void) => () => void;
  call: (call: FrameHomeCall) => Promise<FrameCallResult>;
  map: (vacuumId: string, signal?: AbortSignal) => Promise<FrameVacuumMap>;
  sensorRange: (sensorId: string, days: FrameSensorDays) => Promise<FrameSensorHistory>;
  mediaQueue: (speakerId: string) => Promise<FrameMediaQueue>;
  mediaArt: (
    speakerId: string,
    version: string,
    signal?: AbortSignal,
  ) => Promise<{ bytes: Uint8Array<ArrayBuffer>; type: string }>;
  upkeep: (vacuumId: string) => Promise<FrameVacuumUpkeep>;
  catalog: (signal?: AbortSignal) => Promise<FrameEntityCatalog>;
  close?: () => void;
};

export type FrameVoiceSource = {
  snapshot: () => FrameVoice;
  satellites?: () => string[];
  subscribe: (listener: () => void) => () => void;
  close?: () => void;
};

export type FrameHistorySource = {
  snapshot: () => FrameHistory;
  subscribe: (listener: () => void) => () => void;
  refresh: () => void;
  close?: () => void;
};

export type FrameForecastSource = {
  snapshot: () => FrameForecast;
  subscribe: (listener: () => void) => () => void;
  close?: () => void;
};

export type FrameServersSource = {
  snapshot: () => FrameServers;
  subscribe: (listener: () => void) => () => void;
};

type FramePhotoList = { id: string; focus?: [number, number] }[];

export type FramePhotoLibrary = {
  configured: () => Promise<boolean>;
  albums: (signal?: AbortSignal) => Promise<FrameAlbum[]>;
  assets: (albumId: string, signal?: AbortSignal) => Promise<FramePhotoList>;
  recent: (signal?: AbortSignal) => Promise<FramePhotoList>;
  photo: (assetId: string, signal?: AbortSignal, ifNoneMatch?: string | null) => Promise<Response>;
  facesRefused?: () => boolean;
  searchRefused?: () => boolean;
};

export type AreaIcons = Readonly<Record<string, FrameIconName>>;

export type FrameDependencies = {
  secrets: SecretRows;
  lan: () => FrameLan | undefined;
  authorities: FrameAuthoritiesSource;
  dashboard: () => Promise<Dashboard>;
  commits: () => number;
  weather: () => Promise<FrameWeather | null>;
  linked?: () => Promise<LinkedNeedsNow>;
  linkedChat?: (url: string, key: string) => Promise<FrameChat | undefined>;
  archived?: (keys: string[]) => Promise<readonly Ticket[]>;
  messages: (key: string) => Promise<readonly Message[]>;
  instances?: () => readonly LinkMember[];
  operations: FrameOperations;
  listen?: (chat: string) => Promise<FrameListening>;
  unlisten?: (chat: string) => void;
  home?: (
    pinned: () => string[],
    areaIcons: () => AreaIcons,
    cameras: () => string[],
  ) => FrameHomeSource;
  voice?: () => FrameVoiceSource;
  forecast?: () => FrameForecastSource;
  history?: (entities: () => string[]) => FrameHistorySource;
  photos?: FramePhotoLibrary;
  servers?: FrameServersSource;
  camera?: FrameCameraSource;
  cameraEvents?: (cards: () => Promise<CameraCard[]>) => FrameCameraEventsSource;
  calendar?: FrameCalendarReader;
  theme: { read: () => Promise<FrameTheme>; watch: (changed: () => void) => () => void };
  timeZone: () => string;
  now?: () => number;
  appDirectory?: string;
};

const COMMIT_POLL_MS = 1000;
const LINKED_POLL_MS = 10_000;
const MINUTE = 60_000;
const CALENDAR_WAIT_MS = 10_000;

// oxlint-disable-next-line visor/comments -- a calendar's first read can still be going at startup
/**
 * Right after Visor starts, a calendar's first read may still be going, and the dashboard leaves its
 * events out meanwhile. Reading the same range joins that read, so Today looks again once it's done
 * rather than show a minute of no events on the frame.
 */
export const todayDashboard = async (
  { dashboard, calendar }: Pick<FrameDependencies, 'dashboard' | 'calendar'>,
  now: number,
) => {
  const first = await dashboard();

  if (!first.upcoming?.reading || !calendar) return first;

  await within(
    calendar.read(aroundToday(now)).catch(() => undefined),
    CALENDAR_WAIT_MS,
    undefined,
  );

  return dashboard();
};

const ALBUM_REFRESH_MS = 15 * MINUTE;
const NO_HOME: FrameHome = { connected: false, areas: [], entities: [] };
const NO_HOME_ASSISTANT = 'Connect Home Assistant in Connectors first.';
// A fixed time, so an idle reading doesn't look like a change.
const IDLE_VOICE: FrameVoice = { phase: 'idle', at: new Date(0).toISOString() };
const NO_FORECAST: FrameForecast = { hourly: [], daily: [] };

const every = (ms: number, changed: () => void) => {
  const timer = setInterval(changed, ms);

  return () => clearInterval(timer);
};

const sourceKey = (source: FramePhotoSource) =>
  source.kind === 'album' ? `album:${source.id}` : source.kind;

// The source's name and photos, read again every quarter hour or when the owner picks another. The
// read is shared, so no one request's going away cancels it; Immich's client bounds it itself.
const createPhotoReader = (library: FramePhotoLibrary | undefined, now: () => number) => {
  const held = createPromiseCache<string, Omit<FramePhotos, 'seconds' | 'order'>>({
    ttlMs: ALBUM_REFRESH_MS,
    now,
  });

  const load = async (photos: FramePhotoLibrary, source: FramePhotoSource) => {
    if (source.kind === 'recent') {
      return { album: FRAME_RECENT_PHOTOS_NAME, photos: await photos.recent() };
    }

    const [albums, assets] = await Promise.all([photos.albums(), photos.assets(source.id)]);
    const name = albums.find((entry) => entry.id === source.id)?.name;

    return { ...(name ? { album: name } : {}), photos: assets };
  };

  const read = (source: FramePhotoSource | undefined) => {
    if (!source || !library) return Promise.resolve({ photos: [] });

    return held.read(sourceKey(source), () =>
      load(library, source).then(({ photos, ...named }) => ({
        ...named,
        photos: photos.map(({ id, focus }) => ({ id, ...(focus ? { focus } : {}) })),
      })),
    );
  };

  return {
    read,
    shows: async (source: FramePhotoSource | undefined, id: string) =>
      (await read(source).catch(() => ({ photos: [] }))).photos.some((photo) => photo.id === id),
  };
};

type Parts = {
  dependencies: FrameDependencies;
  settings: FrameSettingsStore;
  photos: ReturnType<typeof createPhotoReader>;
  home?: FrameHomeSource;
  voice?: FrameVoiceSource;
  forecast?: FrameForecastSource;
  history?: FrameHistorySource;
  cameraEvents?: FrameCameraEventsSource;
  answers: ReturnType<typeof createAnswerCache>;
  linked: ReturnType<typeof createLinkedReader>;
  now: () => number;
};

const clockOf = ({ dependencies, now }: Parts) => ({
  now: now(),
  timeZone: dependencies.timeZone(),
});

/**
 * What the linked instances have on now, as last asked. Today reads it without waiting on a peer
 * that's asleep or gone; Today's watch asks again every few seconds, and says when it changed.
 */
const createLinkedReader = (linked: FrameDependencies['linked']) => {
  let latest: LinkedNeedsNow = [];
  let seen = JSON.stringify(latest);

  return {
    latest: () => latest,
    refresh: async () => {
      if (!linked) return false;

      latest = await linked().then(
        (now) => now.filter(({ error }) => !error),
        () => latest,
      );

      const current = JSON.stringify(latest);
      const changed = current !== seen;

      seen = current;

      return changed;
    },
  };
};

const needsOf = (parts: Parts, dashboard: Dashboard, linked: LinkedNeedsNow) => {
  const clock = clockOf(parts);
  const tickets = frameNeeds(dashboard, clock, () => [], linked);

  const asking = tickets.flatMap(({ source }) =>
    source.kind === 'agent' && source.ticket.question ? [source.ticket] : [],
  );

  return Promise.all(asking.map((ticket) => parts.answers(ticket))).then((answers) => {
    const byKey = new Map(asking.map((ticket, index) => [ticket.key, answers[index] ?? []]));

    return frameNeeds(dashboard, clock, (ticket) => byKey.get(ticket.key) ?? [], linked);
  });
};

const todaySource = (parts: Parts): FrameSources['today'] => ({
  read: async () => {
    const [dashboard, weather] = await Promise.all([
      todayDashboard(parts.dependencies, parts.now()),
      parts.dependencies.weather().catch(() => null),
    ]);

    const linked = parts.linked.latest();
    const unlisted = unlistedTodoLinks(dashboard).slice(0, ARCHIVED_KEYS_MAX);

    // A todo may link a chat or ticket that's since been archived, still named by its title.
    const archived = unlisted.length
      ? await (parts.dependencies.archived?.(unlisted) ?? Promise.resolve([])).catch(() => [])
      : [];

    return buildToday(
      dashboard,
      weather ?? undefined,
      await needsOf(parts, dashboard, linked),
      clockOf(parts),
      linked,
      archived,
    );
  },
  watch: (changed) => {
    let seen = parts.dependencies.commits();

    const commits = every(COMMIT_POLL_MS, () => {
      const current = parts.dependencies.commits();

      if (current !== seen) changed();

      seen = current;
    });

    // Events start and end, and todos come due, without a commit.
    const minutes = every(MINUTE, changed);

    // The linked instances commit elsewhere, so what they have on is asked for at once and again
    // every few seconds instead.
    const ask = () => {
      void parts.linked.refresh().then((different) => {
        if (different) changed();
      });
    };

    ask();

    const others = every(LINKED_POLL_MS, ask);

    return () => {
      commits();
      minutes();
      others();
    };
  },
});

const fromSettings = <K extends 'night' | 'brightness' | 'layout'>(
  settings: Parts['settings'],
  key: K,
) => ({
  read: async () => (await settings.read())[key],
  watch: (changed: () => void) => settings.subscribe(changed),
});

const createSources = (parts: Parts): FrameSources => {
  const { settings, home, voice, forecast, history, photos, cameraEvents } = parts;

  return {
    today: todaySource(parts),
    home: {
      read: () => home?.snapshot() ?? NO_HOME,
      watch: (changed) => {
        const stopHome = home?.subscribe(changed);
        // Pinning changes what the snapshot holds.
        const stopSettings = settings.subscribe(changed);

        return () => {
          stopHome?.();
          stopSettings();
        };
      },
    },
    voice: {
      read: () => voice?.snapshot() ?? IDLE_VOICE,
      watch: (changed) => voice?.subscribe(changed) ?? (() => {}),
    },
    photos: {
      read: async () => {
        const current = await settings.read();

        return {
          seconds: current.photoSeconds,
          order: current.photoOrder,
          ...(await photos.read(current.source)),
        };
      },
      watch: (changed) => {
        const stopSettings = settings.subscribe(changed);
        const stopTimer = every(ALBUM_REFRESH_MS, changed);

        return () => {
          stopSettings();
          stopTimer();
        };
      },
    },
    night: fromSettings(settings, 'night'),
    brightness: fromSettings(settings, 'brightness'),
    theme: parts.dependencies.theme,
    layout: fromSettings(settings, 'layout'),
    weather: {
      read: () => forecast?.snapshot() ?? NO_FORECAST,
      watch: (changed) => forecast?.subscribe(changed) ?? (() => {}),
    },
    history: {
      read: () => history?.snapshot() ?? {},
      watch: (changed) => {
        const stopHistory = history?.subscribe(changed);
        // A card added or removed may graph another entity.
        const stopSettings = settings.subscribe(() => history?.refresh());

        return () => {
          stopHistory?.();
          stopSettings();
        };
      },
    },
    servers: {
      read: () => parts.dependencies.servers?.snapshot() ?? NO_FRAME_SERVERS,
      watch: (changed) => parts.dependencies.servers?.subscribe(changed) ?? (() => {}),
    },
    cameras: {
      read: () => cameraEvents?.snapshot() ?? [],
      watch: (changed) => {
        const stopCameras = cameraEvents?.subscribe(changed);
        // A camera card added or removed changes which cameras there are.
        const stopSettings = settings.subscribe(() => cameraEvents?.refresh());

        return () => {
          stopCameras?.();
          stopSettings();
        };
      },
    },
  };
};

const frameAuthorities = async ({
  lan,
  authorities,
}: FrameDependencies): Promise<FrameAuthorities> =>
  lan() ? authorities() : { authorities: [], keys: [] };

const settingsView = async (
  parts: Parts,
  pairings: ReturnType<typeof createFramePairings>,
  presence: FramePresence,
  appUpdates: FrameAppUpdates,
): Promise<FrameSettingsView> => {
  const [current, devices, configured, app, authorities] = await Promise.all([
    parts.settings.read(),
    pairings.list(),
    parts.dependencies.photos?.configured().catch(() => false) ?? false,
    appUpdates.held(),
    frameAuthorities(parts.dependencies).then(
      ({ authorities }) => authorities,
      (error: unknown) => {
        logger.warning('Reading the authorities frames trust failed: {error}', { error });

        return [];
      },
    ),
  ]);

  const { photos } = parts.dependencies;
  const trusted = authorities.map(authorityFingerprint);

  return {
    devices: devices.map((device) => {
      const update = appUpdates.updates.of(device.id);
      const reported = presence.of(device.id);
      const { authorities: _held, ...seen } = reported;
      const trust = frameTrust(reported, trusted);

      return { ...device, ...seen, ...(trust ? { trust } : {}), ...(update ? { update } : {}) };
    }),
    photoSeconds: current.photoSeconds,
    photoOrder: current.photoOrder,
    night: current.night,
    brightness: current.brightness,
    immich: {
      configured,
      ...(current.source ? { source: current.source } : {}),
      ...(photos?.facesRefused?.() ? { facesRefused: true } : {}),
      ...(photos?.searchRefused?.() ? { searchRefused: true } : {}),
    },
    voice: (parts.voice?.satellites?.() ?? []).map((name) => ({ name })),
    lan: Boolean(parts.dependencies.lan()),
    layout: current.layout,
    ...(app ? { app } : {}),
  };
};

const unavailable = (message: string) => new WorkflowControlError('unavailable', message);

const ownerActions = (
  parts: Parts,
  pairings: ReturnType<typeof createFramePairings>,
  presence: FramePresence,
  appUpdates: FrameAppUpdates,
) => {
  const { dependencies, settings, home } = parts;

  return {
    view: () => settingsView(parts, pairings, presence, appUpdates),
    save: async (update: FrameSettingsUpdate) => {
      await settings.save(update);

      return settingsView(parts, pairings, presence, appUpdates);
    },
    setup: async () => {
      const lan = dependencies.lan();

      if (!lan) {
        throw unavailable('Turn on Share on this network first, so the frame can reach Visor.');
      }

      const [authority] = (await frameAuthorities(dependencies)).authorities;

      return pairings.create(lan, authority && authorityFingerprint(authority));
    },
    rename: (id: string, name: string) => pairings.rename(id, name),
    revoke: (id: string) => pairings.revoke(id),
    entities: async (signal?: AbortSignal): Promise<FrameEntityCatalog> =>
      (await home?.catalog(signal)) ?? { connected: false, areas: [], entities: [] },
    albums: async (signal?: AbortSignal) => (await dependencies.photos?.albums(signal)) ?? [],
    uploadApp: async (
      body: ReadableStream<Uint8Array> | null,
      signal: AbortSignal,
      authorized: () => Promise<boolean>,
    ) => {
      await appUpdates.upload(body, signal, authorized);

      return settingsView(parts, pairings, presence, appUpdates);
    },
    sendUpdate: async (id: string, reinstall: boolean) => {
      await appUpdates.send(id, reinstall);

      return settingsView(parts, pairings, presence, appUpdates);
    },
  };
};

const photoActions = (
  library: FramePhotoLibrary | undefined,
  settings: FrameSettingsStore,
  photos: ReturnType<typeof createPhotoReader>,
) => ({
  photo: async (id: string, signal?: AbortSignal, ifNoneMatch?: string | null) => {
    if (!library) throw unavailable('Connect Immich in Connectors first.');

    if (!(await photos.shows((await settings.read()).source, id))) {
      throw new RequestError('not-found', 'That photo is not among the frame’s photos.');
    }

    return library.photo(id, signal, ifNoneMatch);
  },
  photoChoices: async (signal?: AbortSignal): Promise<FramePhotoChoices> => {
    const [current, connected] = await Promise.all([
      settings.read(),
      library?.configured().catch(() => false) ?? false,
    ]);

    const albums = connected && library ? await library.albums(signal) : [];

    return {
      connected,
      ...(current.source ? { source: current.source } : {}),
      order: current.photoOrder,
      albums: albums.slice(0, FRAME_ALBUMS_MAX),
    };
  },
  choosePhotos: async ({ source, order }: FramePhotoChoice) => {
    await settings.save({
      ...(source ? { source } : {}),
      ...(order ? { photoOrder: order } : {}),
    });
  },
});

const homeActions = (home: FrameHomeSource | undefined) => {
  const connected = () => {
    if (!home) throw unavailable(NO_HOME_ASSISTANT);

    return home;
  };

  return {
    call: (call: FrameHomeCall) => connected().call(call),
    vacuumMap: (vacuumId: string, signal?: AbortSignal) => connected().map(vacuumId, signal),
    vacuumUpkeep: (vacuumId: string) => connected().upkeep(vacuumId),
    sensorRange: (sensorId: string, days: FrameSensorDays) =>
      connected().sensorRange(sensorId, days),
    mediaQueue: (speakerId: string) => connected().mediaQueue(speakerId),
    mediaArt: (speakerId: string, version: string, signal?: AbortSignal) =>
      connected().mediaArt(speakerId, version, signal),
  };
};

const cameraActions = (
  settings: ReturnType<typeof createFrameSettings>,
  cameraEvents: FrameCameraEventsSource | undefined,
  dependencies: FrameDependencies,
  now: () => number,
) => {
  const onFrame = (entity: string) => {
    if (!settings.cameras().includes(entity)) {
      throw new RequestError('not-found', 'That camera is not on the frame.');
    }

    if (!cameraEvents) throw unavailable(NO_HOME_ASSISTANT);

    return cameraEvents;
  };

  return {
    cameraToday: (entity: string) => {
      const events = onFrame(entity);
      const timeZone = dependencies.timeZone();

      return events.today(entity, dayStart(dayOf(now(), timeZone), timeZone));
    },
    changeCamera: async (entity: string, change: FrameCameraChange) => {
      const events = onFrame(entity);

      if (change.ring !== undefined) await settings.cameraRing(entity, change.ring);

      if (change.quiet !== undefined) events.quiet(entity, change.quiet);
    },
  };
};

const chatActions = (dependencies: FrameDependencies, now: () => number) => {
  const shownChat = async (key: string) => {
    const ticket = frameChat(await dependencies.dashboard(), now(), key);

    if (!ticket) throw new RequestError('not-found', 'That chat isn’t on the frame.');

    return ticket;
  };

  const linkedChat = async (key: string) => {
    const now = await (dependencies.linked?.() ?? Promise.resolve([]));

    const found = linkedChatOf(
      key,
      now.map(({ instance }) => instance),
    );

    const chat = found && (await dependencies.linkedChat?.(found.instance.url, found.key));

    if (!found || !chat) throw new RequestError('not-found', 'That chat isn’t on the frame.');

    return {
      ...chat,
      on: clip(found.instance.name, FRAME_LIMITS.title),
      instance: badgeOf(found.instance.url, found.instance.name, [found.instance]),
    };
  };

  return {
    chat: async (key: string) => {
      if (isLinkedChatKey(key)) return linkedChat(key);

      const chat = await readFrameChat(dependencies, now(), key);

      if (!chat) throw new RequestError('not-found', 'That chat isn’t on the frame.');

      return chat;
    },
    listen: async (key: string) => {
      await shownChat(key);

      if (!dependencies.listen) throw unavailable(NO_HOME_ASSISTANT);

      return dependencies.listen(key);
    },
    unlisten: async (key: string) => {
      await shownChat(key);
      dependencies.unlisten?.(key);
    },
  };
};

const calendarActions = (dependencies: FrameDependencies, now: () => number) => ({
  calendar: async (view: CalendarView, day: string) => {
    const timeZone = dependencies.timeZone();
    const request = frameCalendarRequest(view, day, timeZone);
    const { range } = request;
    const clock = { now: now(), timeZone };

    const [sources, list, dashboard, theme] = await Promise.all([
      dependencies.calendar?.read(range) ?? Promise.resolve({ events: [], home: [], google: [] }),
      dependencies.calendar?.calendars() ??
        Promise.resolve({ calendars: [], newEvents: 'pi', errors: [] }),
      dependencies.dashboard(),
      dependencies.theme.read(),
    ]);

    const unlisted = unlistedTodoLinks(dashboard).slice(0, ARCHIVED_KEYS_MAX);

    const archived = unlisted.length
      ? await (dependencies.archived?.(unlisted) ?? Promise.resolve([])).catch(() => [])
      : [];

    return buildFrameCalendar({ request, sources, list, dashboard, archived, theme, clock });
  },
});

const createFrameParts = (dependencies: FrameDependencies, now: () => number): Parts => {
  const settings = createFrameSettings(dependencies.secrets('frame-settings'));
  const home = dependencies.home?.(settings.pinned, settings.areaIcons, settings.cameras);
  const voice = dependencies.voice?.();
  const forecast = dependencies.forecast?.();
  const history = dependencies.history?.(settings.pinned);

  const cameraEvents = dependencies.cameraEvents?.(async () =>
    cameraCards((await settings.read()).layout),
  );

  // Preload settings so synchronous readers (pinned, areaIcons, cameras) have values ready.
  void settings.read().catch(logSettingsReadFailure);

  return {
    dependencies,
    settings,
    photos: createPhotoReader(dependencies.photos, now),
    home,
    voice,
    forecast,
    history,
    cameraEvents,
    answers: createAnswerCache(dependencies.messages),
    linked: createLinkedReader(dependencies.linked),
    now,
  };
};

const createDeviceServices = (
  dependencies: FrameDependencies,
  settings: FrameSettingsStore,
  pairings: ReturnType<typeof createFramePairings>,
  now: () => number,
) => {
  const cameras = createFrameCameras({
    ...(dependencies.camera ? { source: dependencies.camera } : {}),
    allowed: (entity) => settings.cameras().includes(entity),
  });

  const presence = createFramePresence();

  const appUpdates = createFrameAppUpdates(
    dependencies.appDirectory ? createFrameAppFile(dependencies.appDirectory) : undefined,
    presence,
    now,
  );

  pairings.onRevoke(cameras.closeDevice);
  pairings.onRevoke(presence.forget);
  pairings.onRevoke(appUpdates.updates.forget);

  return { cameras, presence, appUpdates };
};

export const createFrame = (dependencies: FrameDependencies) => {
  const now = dependencies.now ?? Date.now;
  const parts = createFrameParts(dependencies, now);
  const pairings = createFramePairings(dependencies.secrets('frame'), now);
  const hub = createFrameHub(createSources(parts), { now });

  const { cameras, presence, appUpdates } = createDeviceServices(
    dependencies,
    parts.settings,
    pairings,
    now,
  );

  const actions = createFrameActions({
    operations: dependencies.operations,
    dashboard: dependencies.dashboard,
    needs: (dashboard, offered) =>
      frameNeeds(dashboard, clockOf(parts), offered, parts.linked.latest()),
    answers: parts.answers,
    now,
    timeZone: dependencies.timeZone,
  });

  const afterAction = (action: Promise<void>) => action.then(() => hub.refresh('today'));

  return {
    pairings,
    presence,
    hub,
    cameras,
    rings: (listener: (ring: FrameRing) => void) =>
      parts.cameraEvents?.onRing(listener) ?? (() => {}),
    ...cameraActions(parts.settings, parts.cameraEvents, dependencies, now),
    todo: (id: string, done: boolean) => afterAction(actions.todo(id, done)),
    need: (id: string, action: string) => afterAction(actions.need(id, action)),
    brightness: async (brightness: FrameBrightness) => {
      await parts.settings.save({ brightness });
    },
    ...chatActions(dependencies, now),
    ...calendarActions(dependencies, now),
    ...homeActions(parts.home),
    ...photoActions(dependencies.photos, parts.settings, parts.photos),
    owner: ownerActions(parts, pairings, presence, appUpdates),
    appUpdates,
    authorities: () => frameAuthorities(dependencies),
    close: () => {
      hub.close();
      parts.home?.close?.();
      parts.voice?.close?.();
      parts.forecast?.close?.();
      parts.history?.close?.();
      cameras.closeAll();
      parts.cameraEvents?.close();
    },
  };
};

export type Frame = ReturnType<typeof createFrame>;
