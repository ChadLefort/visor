import { getLogger } from '@logtape/logtape';
import {
  FRAME_QUIET_MS,
  type FrameCameraInfo,
  type FrameCameraToday,
  type FrameRing,
} from '@visor/shared/frame-camera';
import { record } from '@visor/shared/json-shape';

import type { HomeAssistantLive, LiveChange, LiveEntity } from '../live';
import { deviceEntities } from '../registry';
import { text } from '../socket';
import { entityName } from './entity';
import { followHome } from './watch';

const logger = getLogger(['visor', 'home-assistant', 'frame']);

const logRefreshFailure = (error: unknown) => {
  logger.warning('Camera list refresh failed: {error}', { error });
};

/** A camera card's camera, and whether its doorbell fills the frame when it rings. */
type CameraCard = { entity: string; ring: boolean };

type CameraLive = Pick<
  HomeAssistantLive,
  'entities' | 'area' | 'onChange' | 'registry' | 'retain' | 'command'
>;

export type CameraEventsOptions = {
  live: CameraLive;
  /** The cameras the layout's camera cards name. */
  cards: () => Promise<CameraCard[]>;
  now?: () => number;
};

/** A ring older than this when Visor hears of it is history, like one replayed after a restart. */
const FRESH_MS = 60_000;
/** One ring per camera in this long, however often the button is pressed. */
const RING_GAP_MS = 30_000;

type Kind = 'ring' | 'motion';

/**
 * What an event entity reports: a doorbell press or motion. Home Assistant gives event entities a
 * device class; Nest's are `doorbell` and `motion`, with `doorbell_chime` and `camera_motion`
 * among their event types.
 */
const kindOf = (id: string, entity: LiveEntity): Kind | undefined => {
  const deviceClass = text(entity.attributes.device_class);
  const types = Array.isArray(entity.attributes.event_types) ? entity.attributes.event_types : [];

  if (deviceClass === 'doorbell' || types.includes('doorbell_chime') || id.endsWith('_chime'))
    return 'ring';

  if (deviceClass === 'motion' || types.includes('camera_motion') || id.endsWith('_motion'))
    return 'motion';

  return undefined;
};

/** An event entity's state is when it last fired, while Home Assistant knows. */
const firedAt = (state: string) => {
  const time = Date.parse(state);

  return Number.isNaN(time) ? undefined : time;
};

/** Each camera's doorbell and motion event entities, found on the camera's own device. */
const eventsByCamera = (live: CameraLive, cameras: readonly string[]) => {
  const registry = live.registry();
  const entities = live.entities();
  const events = new Map<string, Partial<Record<Kind, string>>>();

  for (const camera of cameras) {
    const found: Partial<Record<Kind, string>> = {};

    for (const { id } of deviceEntities(registry, camera, ['event'])) {
      const entity = entities.get(id);
      const kind = entity && kindOf(id, entity);

      if (kind && !found[kind]) found[kind] = id;
    }

    events.set(camera, found);
  }

  return events;
};

const instant = (live: CameraLive, id: string | undefined) => {
  const state = id ? live.entities().get(id)?.state : undefined;
  const time = state ? firedAt(state) : undefined;

  return time === undefined ? undefined : new Date(time).toISOString();
};

/** Each camera with its name and when it last rang and saw motion, as Home Assistant has them. */
const readCameras = (
  live: CameraLive,
  cameras: readonly string[],
  events: ReadonlyMap<string, Partial<Record<Kind, string>>>,
  quietUntil: (camera: string) => number | undefined,
): FrameCameraInfo[] =>
  cameras.map((id) => {
    const found = events.get(id) ?? {};
    const rang = instant(live, found.ring);
    const moved = instant(live, found.motion);
    const area = live.area(id);
    const quiet = quietUntil(id);

    return {
      id,
      name: entityName(id, live.entities().get(id)?.attributes ?? {}),
      ...(area ? { area } : {}),
      ...(rang ? { ring: rang } : {}),
      ...(moved ? { motion: moved } : {}),
      ...(quiet === undefined ? {} : { quiet: new Date(quiet).toISOString() }),
    };
  });

const TODAY_MOST = 50;

/**
 * Each time an event entity fired since `since`, from Home Assistant's history: its states are the
 * times it fired, so each new one is a ring or motion.
 */
const readToday = async (
  live: CameraLive,
  found: Partial<Record<Kind, string>>,
  since: number,
  now: number,
): Promise<FrameCameraToday> => {
  const ids = (['ring', 'motion'] as const).flatMap((kind) => {
    const id = found[kind];

    return id ? [[kind, id] as const] : [];
  });

  if (!ids.length) return { events: [] };

  const result = record(
    await live.command({
      type: 'history/history_during_period',
      start_time: new Date(since).toISOString(),
      end_time: new Date(now).toISOString(),
      entity_ids: ids.map(([, id]) => id),
      minimal_response: true,
      no_attributes: true,
      significant_changes_only: false,
    }),
  );

  const events = ids.flatMap(([kind, id]) => {
    const rows = result[id];
    const times = new Set<number>();

    for (const row of Array.isArray(rows) ? rows : []) {
      const state = record(row).s;
      const at = typeof state === 'string' ? firedAt(state) : undefined;

      if (at !== undefined && at >= since && at <= now) times.add(at);
    }

    return [...times].map((at) => ({ kind, at }));
  });

  return {
    events: events
      .sort((a, b) => b.at - a.at)
      .slice(0, TODAY_MOST)
      .map(({ kind, at }) => ({ kind, at: new Date(at).toISOString() })),
  };
};

/**
 * The doorbells' presses: a doorbell entity's state moving on to a fresh time rings its camera,
 * when its card wants that and it didn't ring in the last 30 seconds. A state seen first is only
 * remembered.
 */
const createDoorbells = (
  cards: CameraEventsOptions['cards'],
  now: () => number,
  ringers: ReadonlySet<(ring: FrameRing) => void>,
  quietUntil: (camera: string) => number | undefined,
) => {
  const seen = new Map<string, string>();
  const rangAt = new Map<string, number>();

  const ring = async (camera: string, at: number) => {
    const card = (await cards()).find((entry) => entry.entity === camera);
    const last = rangAt.get(camera);

    if (
      !card?.ring ||
      quietUntil(camera) !== undefined ||
      (last !== undefined && at - last < RING_GAP_MS)
    )
      return;

    rangAt.set(camera, at);

    for (const listener of ringers) listener({ camera, at: new Date(at).toISOString() });
  };

  return {
    /** Knows a doorbell's state without ringing for it. */
    know: (id: string, state: string | undefined) => {
      if (state && !seen.has(id)) seen.set(id, state);
    },
    /** A doorbell entity's state now: a press, if it's new and fresh. */
    heard: (camera: string, id: string, state: string | undefined) => {
      const before = seen.get(id);

      if (!state) return;

      seen.set(id, state);

      const at = firedAt(state);

      if (before === undefined || before === state || at === undefined) return;

      if (now() - at < FRESH_MS)
        void ring(camera, at).catch((error: unknown) => {
          logger.warning('Doorbell ring handling failed: {error}', { error });
        });
    },
  };
};

/** Until when each camera's doorbell stays quiet, as a camera view asked: an hour from then. */
const createQuiet = (now: () => number) => {
  const quiet = new Map<string, number>();

  return {
    until: (camera: string) => {
      const until = quiet.get(camera);

      return until !== undefined && until > now() ? until : undefined;
    },
    set: (camera: string, on: boolean) => {
      if (on) quiet.set(camera, now() + FRAME_QUIET_MS);
      else quiet.delete(camera);
    },
  };
};

/**
 * The layout's cameras for the frame: their names and when each last rang and saw motion, and
 * each doorbell press as it happens. A press counts only when Home Assistant reports it fresh,
 * so a reconnect or a restart never rings the frame again.
 */
export const createCameraEvents = ({ live, cards, now = Date.now }: CameraEventsOptions) => {
  const listeners = new Set<() => void>();
  const ringers = new Set<(ring: FrameRing) => void>();
  const quiet = createQuiet(now);

  const doorbells = createDoorbells(cards, now, ringers, quiet.until);

  let watched: string[] = [];
  let events = new Map<string, Partial<Record<Kind, string>>>();

  // Which event entities belong to which camera, read again only when that may have changed.
  const findEvents = () => {
    events = eventsByCamera(live, watched);

    for (const found of events.values())
      if (found.ring) doorbells.know(found.ring, live.entities().get(found.ring)?.state);
  };

  const changed = ({ entities: ids, registries }: LiveChange) => {
    if (registries || [...ids].some((id) => id.startsWith('event.'))) findEvents();

    let relevant = registries;

    for (const [camera, found] of events) {
      if (found.ring && ids.has(found.ring))
        doorbells.heard(camera, found.ring, live.entities().get(found.ring)?.state);

      relevant ||=
        ids.has(camera) ||
        (found.ring !== undefined && ids.has(found.ring)) ||
        (found.motion !== undefined && ids.has(found.motion));
    }

    if (relevant) for (const listener of listeners) listener();
  };

  const following = followHome(live, changed);
  const start = following.start;

  const settle = () => {
    if (!listeners.size && !ringers.size) following.stop();
  };

  const refreshCameras = async () => {
    watched = [...new Set((await cards()).map((card) => card.entity))];
    findEvents();
  };

  return {
    /** The cameras section: each camera card's camera, named, with its last ring and motion. */
    snapshot: async (): Promise<FrameCameraInfo[]> => {
      await refreshCameras();

      return readCameras(live, watched, events, quiet.until);
    },
    /** Today's rings and motion since `since`, newest first. */
    today: async (camera: string, since: number) => {
      await refreshCameras();

      return readToday(live, events.get(camera) ?? {}, since, now());
    },
    /** Keeps a camera's doorbell from ringing the frames for an hour, or ends that. */
    quiet: (camera: string, on: boolean) => {
      quiet.set(camera, on);

      for (const listener of listeners) listener();
    },
    /** Hears when the cameras section may have changed. */
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      start();

      return () => {
        listeners.delete(listener);
        settle();
      };
    },
    /** Hears each doorbell press from now on. */
    onRing: (listener: (ring: FrameRing) => void) => {
      ringers.add(listener);
      start();
      void refreshCameras().catch(logRefreshFailure);

      return () => {
        ringers.delete(listener);
        settle();
      };
    },
    /** The camera cards may have changed. */
    refresh: () => {
      void refreshCameras()
        .then(() => {
          for (const listener of listeners) listener();
        })
        .catch(logRefreshFailure);
    },
    close: () => {
      listeners.clear();
      ringers.clear();
      following.stop();
    },
  };
};
