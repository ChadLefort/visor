import { getLogger } from '@logtape/logtape';
import { ARCHIVED_KEYS_MAX } from '@visor/shared/archive';
import type { Dashboard } from '@visor/shared/dashboard';
import {
  FRAME_ALBUMS_MAX,
  FRAME_LIMITS,
  FRAME_RECENT_PHOTOS_NAME,
  type FrameAlbum,
  type FrameBrightness,
  type FrameCallResult,
  type FrameChat,
  type FrameEntityCatalog,
  type FrameForecast,
  type FrameHistory,
  type FrameHome,
  type FrameHomeCall,
  type FrameListening,
  type FramePhotoChoice,
  type FramePhotoChoices,
  type FramePhotos,
  type FramePhotoSource,
  type FrameSettingsUpdate,
  type FrameSettingsView,
  type FrameTheme,
  type FrameVoice,
  type FrameWeather,
} from '@visor/shared/frame';
import type { FrameAuthorities } from '@visor/shared/frame-authorities';
import type { FrameCameraChange, FrameRing } from '@visor/shared/frame-camera';
import type {
  FrameMediaQueue,
  FrameSensorDays,
  FrameSensorHistory,
} from '@visor/shared/frame-devices';
import type { FrameIconName } from '@visor/shared/frame-icons';
import { type FrameServers, NO_FRAME_SERVERS } from '@visor/shared/frame-servers';
import type { FrameVacuumMap, FrameVacuumUpkeep } from '@visor/shared/frame-vacuum';
import type { LinkedNow, LinkMember } from '@visor/shared/link';
import { dayOf, dayStart } from '@visor/shared/needs-you-calendar';
import { RequestError, WorkflowControlError } from '@visor/shared/responses';
import type { Message, Ticket } from '@visor/shared/types';

import { createPromiseCache } from '@/server/cache/promises';
import { clip } from '@/server/chats/text';
import type { SecretRows } from '@/server/database/secret-rows';
import { createAnswerCache } from '@/server/needs/answers';

import { createFrameActions, type FrameOperations } from './actions';
import { createFrameAppFile } from './app-file';
import { createFrameAppUpdates, type FrameAppUpdates } from './app-update';
import { authorityFingerprint, type FrameAuthoritiesSource, frameTrust } from './authorities';
import { badgeOf } from './badge';
import {
  type CameraCard,
  cameraCards,
  createFrameCameras,
  type FrameCameraEventsSource,
  type FrameCameraSource,
} from './camera';
import { readFrameChat } from './chat';
import { createFrameHub, type FrameSources } from './hub';
import { createFramePairings, type FrameLan } from './pairing';
import { createFramePresence, type FramePresence } from './presence';
import { createFrameSettings, type FrameSettingsStore } from './settings';
import { buildToday, frameChat, frameNeeds, linkedChatOf, unlistedTodoLinks } from './today';

const logger = getLogger(['visor', 'frame']);

const logSettingsReadFailure = (error: unknown) => {
  logger.warning('Initial frame settings could not be read: {error}', { error });
};

/** Home Assistant's pinned entities for the frame, kept live (home-assistant/frame/home.ts). */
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

/** What Home Assistant's voice satellites are doing (home-assistant/frame/voice.ts). */
export type FrameVoiceSource = {
  snapshot: () => FrameVoice;
  satellites?: () => string[];
  subscribe: (listener: () => void) => () => void;
  close?: () => void;
};

/** The last day of the cards' numeric sensors and thermostats (home-assistant/frame/history.ts). */
export type FrameHistorySource = {
  snapshot: () => FrameHistory;
  subscribe: (listener: () => void) => () => void;
  /** The cards may have changed what's graphed. */
  refresh: () => void;
  close?: () => void;
};

/** The home's weather and forecasts, kept live (home-assistant/frame/forecast.ts). */
export type FrameForecastSource = {
  snapshot: () => FrameForecast;
  subscribe: (listener: () => void) => () => void;
  close?: () => void;
};

/** Beszel's systems, read every minute (beszel/service.ts). */
export type FrameServersSource = {
  snapshot: () => FrameServers;
  subscribe: (listener: () => void) => () => void;
};

type FramePhotoList = { id: string; focus?: [number, number] }[];

/** Immich's albums and newest photos, resized for the frame (immich/). */
export type FramePhotoLibrary = {
  configured: () => Promise<boolean>;
  albums: (signal?: AbortSignal) => Promise<FrameAlbum[]>;
  /** In album order; `focus` is where the photo's faces are, when Immich found any. */
  assets: (albumId: string, signal?: AbortSignal) => Promise<FramePhotoList>;
  /** The library's newest photos on its timeline, newest first. */
  recent: (signal?: AbortSignal) => Promise<FramePhotoList>;
  /** The JPEG with its ETag and caching, or a 304 when `ifNoneMatch` names it. */
  photo: (assetId: string, signal?: AbortSignal, ifNoneMatch?: string | null) => Promise<Response>;
  /** Whether Immich refused to say where faces are, since its key lacks `face.read`. */
  facesRefused?: () => boolean;
  /** Whether Immich refused to list photos, since its key lacks `asset.read`. */
  searchRefused?: () => boolean;
};

export type AreaIcons = Readonly<Record<string, FrameIconName>>;

export type FrameDependencies = {
  secrets: SecretRows;
  /** Where frames reach Visor, while LAN sharing is on. */
  lan: () => FrameLan | undefined;
  /** The certificate authorities frames trust, while LAN sharing is on. */
  authorities: FrameAuthoritiesSource;
  dashboard: () => Promise<Dashboard>;
  /** How many commits the Harness has settled, which changes whenever the dashboard may. */
  commits: () => number;
  weather: () => Promise<FrameWeather | null>;
  /** What the linked instances have on now, for Today's Needs you and Working. */
  linked?: () => Promise<LinkedNow>;
  /** A linked instance's chat, as that instance's frame would show it. */
  linkedChat?: (url: string, key: string) => Promise<FrameChat | undefined>;
  /** Archived conversations by key, which the dashboard leaves out, for todos' links. */
  archived?: (keys: string[]) => Promise<readonly Ticket[]>;
  messages: (key: string) => Promise<readonly Message[]>;
  /** The other linked instances, whose badges their reports show in a chat. */
  instances?: () => readonly LinkMember[];
  operations: FrameOperations;
  /** Starts a voice satellite listening, its next request going to `chat` (home-assistant/frame/runtime.ts). */
  listen?: (chat: string) => Promise<FrameListening>;
  /** Sends what a satellite hears next back to the day's chat. */
  unlisten?: (chat: string) => void;
  home?: (
    pinned: () => string[],
    areaIcons: () => AreaIcons,
    cameras: () => string[],
  ) => FrameHomeSource;
  voice?: () => FrameVoiceSource;
  forecast?: () => FrameForecastSource;
  /** Graphs for the entities the cards show, which it reads through `entities`. */
  history?: (entities: () => string[]) => FrameHistorySource;
  photos?: FramePhotoLibrary;
  servers?: FrameServersSource;
  /** Home Assistant's cameras, for the frame's live views. */
  camera?: FrameCameraSource;
  /** The camera cards' cameras: their last ring and motion, and each doorbell press. */
  cameraEvents?: (cards: () => Promise<CameraCard[]>) => FrameCameraEventsSource;
  theme: { read: () => Promise<FrameTheme>; watch: (changed: () => void) => () => void };
  timeZone: () => string;
  now?: () => number;
  /** The profile's folder for the frame app's APK that Visor sends frames. */
  appFolder?: string;
};

const COMMIT_POLL_MS = 1000;
const LINKED_POLL_MS = 10_000;
const MINUTE = 60_000;
const READING_RETRY_MS = 2000;

/**
 * The dashboard for Today. Right after Visor starts, a calendar's first read may still be going,
 * and the dashboard leaves its events out meanwhile: one more look a moment later finds them,
 * rather than a minute of no events on the frame.
 */
export const settledDashboard = async (
  dashboard: () => Promise<Dashboard>,
  wait: (ms: number) => Promise<unknown> = Bun.sleep,
) => {
  const first = await dashboard();

  if (!first.upcoming?.reading) return first;

  await wait(READING_RETRY_MS);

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

// The same source, for telling whether the one read last is still the one shown.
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
    if (source.kind === 'recent')
      return { album: FRAME_RECENT_PHOTOS_NAME, photos: await photos.recent() };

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
    /** Whether a photo is among the source's the frame shows, as last read. */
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
  let latest: LinkedNow = [];
  let seen = JSON.stringify(latest);

  return {
    latest: () => latest,
    /** Asks the linked instances again; true when what they have on changed. */
    refresh: async () => {
      if (!linked) return false;

      // One that didn't answer has nothing to list; a failed ask keeps the last answer.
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

const needsOf = (parts: Parts, dashboard: Dashboard, linked: LinkedNow) => {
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
      settledDashboard(parts.dependencies.dashboard),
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

// A section that is one of the owner's settings, sent again when they save.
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
    // Sent again only when the owner's layout changed, since the hub compares each reading.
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

// Settings, Frame's side: the settings view and saving, setup codes, revoking, and what to pick.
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

      if (!lan)
        throw unavailable('Turn on Share on this network first, so the frame can reach Visor.');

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

/** A frame's photos: one of the source it shows, and its quick controls' choice of source. */
const photoActions = (
  library: FramePhotoLibrary | undefined,
  settings: FrameSettingsStore,
  photos: ReturnType<typeof createPhotoReader>,
) => ({
  /**
   * A frame serves only photos from the chosen source, and a paired frame may change that source,
   * as Settings can.
   */
  photo: async (id: string, signal?: AbortSignal, ifNoneMatch?: string | null) => {
    if (!library) throw unavailable('Connect Immich in Connectors first.');

    if (!(await photos.shows((await settings.read()).source, id)))
      throw new RequestError('not-found', 'That photo is not among the frame’s photos.');

    return library.photo(id, signal, ifNoneMatch);
  },
  /** The source and order shown now, and the albums to choose from while Immich is connected. */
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
  /** A paired frame may change the source every frame shows, as Settings, Frame can. */
  choosePhotos: async ({ source, order }: FramePhotoChoice) => {
    await settings.save({
      ...(source ? { source } : {}),
      ...(order ? { photoOrder: order } : {}),
    });
  },
});

/**
 * Home Assistant for the frame: calls to its pinned entities, a vacuum's map and upkeep, a sensor's
 * longer range, and a speaker's queue and artwork.
 */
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

/** A camera's view beside its video: today's rings and motion, and its doorbell's settings. */
const cameraActions = (
  settings: ReturnType<typeof createFrameSettings>,
  cameraEvents: FrameCameraEventsSource | undefined,
  dependencies: FrameDependencies,
  now: () => number,
) => {
  const onFrame = (entity: string) => {
    if (!settings.cameras().includes(entity))
      throw new RequestError('not-found', 'That camera is not on the frame.');

    if (!cameraEvents) throw unavailable(NO_HOME_ASSISTANT);

    return cameraEvents;
  };

  return {
    /** A camera card's camera's rings and motion since midnight, in the owner's time zone. */
    cameraToday: (entity: string) => {
      const events = onFrame(entity);
      const timeZone = dependencies.timeZone();

      return events.today(entity, dayStart(dayOf(now(), timeZone), timeZone));
    },
    /** A camera view's change: its cards' ring setting, saved as Settings, Frame saves it, or quiet. */
    changeCamera: async (entity: string, change: FrameCameraChange) => {
      const events = onFrame(entity);

      if (change.ring !== undefined) await settings.cameraRing(entity, change.ring);

      if (change.quiet !== undefined) events.quiet(entity, change.quiet);
    },
  };
};

/** The conversation view: a chat Today lists, read-only, and a voice satellite to answer it by. */
const chatActions = (dependencies: FrameDependencies, now: () => number) => {
  // A chat the frame may show, or a 404 that says no more than that.
  const shownChat = async (key: string) => {
    const ticket = frameChat(await dependencies.dashboard(), now(), key);

    if (!ticket) throw new RequestError('not-found', 'That chat isn’t on the frame.');

    return ticket;
  };

  // A linked instance's chat, read from that instance, by the instance it's on.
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
    /** Its latest messages as plain text. */
    chat: async (key: string) => {
      if (key.startsWith('linked~')) return linkedChat(key);

      const chat = await readFrameChat(dependencies, now(), key);

      if (!chat) throw new RequestError('not-found', 'That chat isn’t on the frame.');

      return chat;
    },
    /** Starts a voice satellite listening; what it hears next goes to that chat. */
    listen: async (key: string) => {
      await shownChat(key);

      if (!dependencies.listen) throw unavailable(NO_HOME_ASSISTANT);

      return dependencies.listen(key);
    },
    /** Takes a listen back: what a satellite hears next goes to the day's chat again. */
    unlisten: async (key: string) => {
      await shownChat(key);
      dependencies.unlisten?.(key);
    },
  };
};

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
    dependencies.appFolder ? createFrameAppFile(dependencies.appFolder) : undefined,
    presence,
    now,
  );

  pairings.onRevoke(cameras.closeDevice);
  pairings.onRevoke(presence.forget);
  pairings.onRevoke(appUpdates.updates.forget);

  return { cameras, presence, appUpdates };
};

/**
 * The frame: its pairings, the owner's settings for it, its one shared stream and what it may do.
 * Home Assistant, Immich and Beszel come from their own features; without them the frame shows none.
 */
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
    needs: (dashboard, offered) => frameNeeds(dashboard, clockOf(parts), offered),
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
    /** Hears each doorbell press of a camera card that rings, from now on. */
    rings: (listener: (ring: FrameRing) => void) =>
      parts.cameraEvents?.onRing(listener) ?? (() => {}),
    ...cameraActions(parts.settings, parts.cameraEvents, dependencies, now),
    todo: (id: string, done: boolean) => afterAction(actions.todo(id, done)),
    need: (id: string, action: string) => afterAction(actions.need(id, action)),
    /** A frame's quick controls set the brightness every frame follows, as Settings, Frame does. */
    brightness: async (brightness: FrameBrightness) => {
      await parts.settings.save({ brightness });
    },
    ...chatActions(dependencies, now),
    ...homeActions(parts.home),
    ...photoActions(dependencies.photos, parts.settings, parts.photos),
    owner: ownerActions(parts, pairings, presence, appUpdates),
    appUpdates,
    /** What a frame fetches to trust beside its pinned certificate. */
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
