import { getLogger } from '@logtape/logtape';
import { channels } from '@visor/shared/appearance/themes';
import type { VoicePeRing } from '@visor/shared/integrations/home-assistant';

import type { HomeAssistantClient, HomeServiceCall } from './client';
import type { HomeAssistantLive, LiveChange, LiveEntity } from './live';
import type { Registry, RegistryDevice, RegistryEntity } from './registry';

const logger = getLogger(['visor', 'home-assistant', 'voice-pe']);

// The Voice PE's ESPHome project is "Nabu Casa.Home Assistant Voice PE", which Home Assistant
// splits into the device's manufacturer and model. Visor's firmware keeps the same project.
const MANUFACTURER = 'Nabu Casa';
const MODEL = 'Home Assistant Voice';
const RING_NAME = 'LED Ring';

// ESPHome names a device's actions `esphome.<node name>_<action>`; only Visor's firmware has this one.
const PALETTE_ACTION = '_set_visor_palette';

type Rgb = [number, number, number];

/** The theme colors the ring draws with, as red, green and blue from 0 to 255. */
type VoicePePalette = Record<'accent' | 'warning' | 'danger' | 'info', Rgb>;

const isVoicePe = (device: RegistryDevice) =>
  device.manufacturer === MANUFACTURER && (device.model ?? '').startsWith(MODEL);

const enabledOnEsphome = (entity: RegistryEntity) =>
  entity.platform === 'esphome' && !entity.disabled && entity.device !== undefined;

const isRingLight = (entity: RegistryEntity) =>
  entity.id.startsWith('light.') &&
  enabledOnEsphome(entity) &&
  (entity.originalName === RING_NAME || entity.id.endsWith('_led_ring'));

/**
 * The LED Ring light of every Voice PE in the registries: an ESPHome light named LED Ring on a
 * device Home Assistant lists as a Nabu Casa Home Assistant Voice, or on an ESPHome voice satellite,
 * as a Voice PE built in the ESPHome Device Builder shows up. Visor changes no other light.
 */
export const findVoicePeRings = ({ devices, entities }: Registry) => {
  const voicePes = new Set([...devices.values()].filter(isVoicePe).map((device) => device.id));

  for (const entity of entities.values())
    if (entity.id.startsWith('assist_satellite.') && enabledOnEsphome(entity) && entity.device)
      voicePes.add(entity.device);

  return [...entities.values()]
    .filter((entity) => isRingLight(entity) && voicePes.has(entity.device ?? ''))
    .map((entity) => entity.id)
    .sort();
};

/** The palette actions of Voice PEs running Visor's firmware, from Home Assistant's service list. */
const findPaletteActions = (domains: Awaited<ReturnType<HomeAssistantClient['services']>>) =>
  domains
    .filter(({ domain }) => domain === 'esphome')
    .flatMap(({ services }) => Object.keys(services))
    .filter((service) => service.endsWith(PALETTE_ACTION))
    .sort();

const HEX = /^#[0-9a-f]{6}$/i;

const rgb = (hex: string | undefined): Rgb | undefined => {
  if (!hex || !HEX.test(hex)) return undefined;

  const [red = 0, green = 0, blue = 0] = channels(hex);

  return [red, green, blue];
};

/** The ring's colors from the active theme's tokens, or undefined if one isn't a plain hex color. */
export const voicePePalette = (tokens: Record<string, string>): VoicePePalette | undefined => {
  const accent = rgb(tokens.accent);
  const warning = rgb(tokens.warning);
  const danger = rgb(tokens.danger);
  const info = rgb(tokens.info);

  return accent && warning && danger && info ? { accent, warning, danger, info } : undefined;
};

const reachable = (entity: LiveEntity | undefined) =>
  entity !== undefined && entity.state !== 'unavailable' && entity.state !== 'unknown';

const sameRgb = (reported: unknown, wanted: Rgb) =>
  Array.isArray(reported) && wanted.every((channel, index) => reported[index] === channel);

// Home Assistant reports color and brightness only while a light is on, brightness from 0 to 255.
const shows = (entity: LiveEntity, accent: Rgb, brightness: number) =>
  entity.state === 'on' &&
  sameRgb(entity.attributes.rgb_color, accent) &&
  Math.round((Number(entity.attributes.brightness) / 255) * 100) === brightness;

type Wanted = { palette: VoicePePalette; ring: VoicePeRing };

/** A ring's color and brightness, which is all a sync has to remember about it. */
const colorKey = ({ palette, ring }: Wanted) => JSON.stringify([palette.accent, ring.brightness]);

/**
 * The fewest calls that leave a ring in the accent, on or off as the owner chose. `colored` says
 * Visor already set this color, since the ring doesn't report it while off. The firmware's
 * animations read the ring's color even while it's off, so turning it off keeps the color for them.
 */
const ringCalls = (
  entity_id: string,
  entity: LiveEntity,
  colored: boolean,
  { palette, ring }: Wanted,
): HomeServiceCall[] => {
  const turnOn = {
    domain: 'light',
    service: 'turn_on',
    data: { entity_id, rgb_color: palette.accent, brightness_pct: ring.brightness },
  };

  const turnOff = { domain: 'light', service: 'turn_off', data: { entity_id } };
  const on = entity.state === 'on';

  if (!colored && !shows(entity, palette.accent, ring.brightness))
    return ring.idle === 'off' ? [turnOn, turnOff] : [turnOn];

  if (ring.idle === 'off') return on ? [turnOff] : [];

  return on ? [] : [turnOn];
};

type VoicePeSyncOptions = {
  live: Pick<HomeAssistantLive, 'retain' | 'onChange' | 'connected' | 'entities' | 'registry'>;
  client: Pick<HomeAssistantClient, 'callService' | 'services'>;
  /** The owner's choices, read again on every sync. */
  ring: () => Promise<VoicePeRing>;
  /** The active theme's concrete tokens. */
  tokens: () => Promise<Record<string, string>>;
  /** Calls `changed` after every saved appearance change; returns the unsubscribe. */
  watchTheme: (changed: () => void) => () => void;
  debounceMs?: number;
  /** Waits before trying a ring or firmware that failed again, doubling from `first` up to `max`. */
  retry?: { first: number; max: number };
  /** Runs `run` after `ms`, returning what cancels it: a timer, unless a test keeps the time. */
  schedule?: Schedule;
  /** Told whenever a sync finishes with no other running or waiting to start, whatever it sent. */
  onIdle?: () => void;
};

type Schedule = (run: () => void, ms: number) => () => void;

const later: Schedule = (run, ms) => {
  const timer = setTimeout(run, ms);

  return () => clearTimeout(timer);
};

const send = async (client: VoicePeSyncOptions['client'], calls: HomeServiceCall[]) => {
  for (const { domain, service, data } of calls) {
    try {
      await client.callService(domain, service, data);
    } catch (error) {
      logger.warning('Home Assistant refused {domain}.{service}: {error}', {
        domain,
        service,
        error,
      });

      return false;
    }
  }

  return true;
};

/** One thing a sync themes: a ring, or a firmware's palette action. */
type Target = { id: string; key: string; calls: () => HomeServiceCall[] };

const readWanted = async (options: VoicePeSyncOptions): Promise<Wanted | undefined> => {
  const ring = await options.ring();

  if (!ring.enabled || !options.live.connected()) return undefined;

  const palette = voicePePalette(await options.tokens());

  return palette ? { palette, ring } : undefined;
};

/**
 * Remembers what each ring and firmware last took, and how long to leave one that failed. One that
 * fails never holds the others back, and is tried again later, less often each time.
 */
const createLedger = (retry: { first: number; max: number }) => {
  const applied = new Map<string, string>();
  const failures = new Map<string, { count: number; until: number }>();

  return {
    applied,
    due: (id: string) => (failures.get(id)?.until ?? 0) <= Date.now(),
    done: (id: string, key: string) => {
      applied.set(id, key);
      failures.delete(id);
    },
    failed: (id: string) => {
      const count = (failures.get(id)?.count ?? 0) + 1;

      failures.set(id, {
        count,
        until: Date.now() + Math.min(retry.first * 2 ** (count - 1), retry.max),
      });
    },
    /** How long until the next failed one is due, if any failed. */
    nextRetry: () => {
      const untils = [...failures.values()].map(({ until }) => until);

      return untils.length ? Math.max(0, Math.min(...untils) - Date.now()) : undefined;
    },
    forget: (id: string) => {
      applied.delete(id);
      failures.delete(id);
    },
    clear: () => {
      applied.clear();
      failures.clear();
    },
  };
};

/** Runs `job` once a burst of requests settles, one run at a time; a request mid-run runs it again. */
const createRunner = (
  job: () => Promise<void>,
  { debounceMs = 250, schedule: wait = later, onIdle }: VoicePeSyncOptions,
  active: () => boolean,
) => {
  let cancel: (() => void) | undefined;
  let running = false;
  let again = false;

  const run = () => {
    cancel = undefined;

    if (running) {
      again = true;

      return;
    }

    running = true;
    job()
      .catch((error: unknown) => {
        logger.warning('Voice PE rings could not be themed: {error}', { error });
      })
      .finally(() => {
        running = false;

        if (again) {
          again = false;
          schedule();
        }

        if (!cancel) onIdle?.();
      });
  };

  const schedule = () => {
    if (!active() || cancel) return;

    cancel = wait(run, debounceMs);
  };

  return {
    schedule,
    stop: () => {
      cancel?.();
      cancel = undefined;
    },
  };
};

/**
 * The rings in the registries, walked again only when Home Assistant sends new ones, and whether
 * each was last seen reachable. A ring going away or coming back is news; its own on and off isn't.
 */
const createRingWatch = (live: VoicePeSyncOptions['live']) => {
  const seen = new Map<string, boolean>();
  let found: { registry: Registry; rings: string[] } | undefined;

  const rings = () => {
    const registry = live.registry();

    if (found?.registry !== registry) found = { registry, rings: findVoicePeRings(registry) };

    return found.rings;
  };

  return {
    rings,
    /** The rings reachable now, noting each one's availability. */
    reachable: () =>
      rings().filter((id) => {
        const now = reachable(live.entities().get(id));

        seen.set(id, now);

        return now;
      }),
    /** The rings among `entities` that went away or came back since last seen. */
    moved: (entities: ReadonlySet<string>) =>
      rings().filter((id) => {
        if (!entities.has(id)) return false;

        const now = reachable(live.entities().get(id));
        const moved = seen.get(id) !== now;

        seen.set(id, now);

        return moved;
      }),
    clear: () => seen.clear(),
  };
};

/** What a sync themes: each Visor firmware's palette, then each reachable ring. */
const planTargets = async (
  options: VoicePeSyncOptions,
  ledger: ReturnType<typeof createLedger>,
  watch: ReturnType<typeof createRingWatch>,
  wanted: Wanted,
): Promise<Target[]> => {
  const key = colorKey(wanted);
  const palette = JSON.stringify(wanted.palette);
  const actions = findPaletteActions(await options.client.services());

  const firmware = actions.map((service) => ({
    id: service,
    key: palette,
    calls: () =>
      ledger.applied.get(service) === palette
        ? []
        : [{ domain: 'esphome', service, data: { ...wanted.palette } }],
  }));

  const lights = watch.reachable().flatMap((id) => {
    const entity = options.live.entities().get(id);

    return entity
      ? [{ id, key, calls: () => ringCalls(id, entity, ledger.applied.get(id) === key, wanted) }]
      : [];
  });

  return [...firmware, ...lights];
};

const syncTargets = async (
  options: VoicePeSyncOptions,
  ledger: ReturnType<typeof createLedger>,
  watch: ReturnType<typeof createRingWatch>,
) => {
  const wanted = await readWanted(options);

  if (!wanted) return false;

  for (const target of await planTargets(options, ledger, watch, wanted)) {
    if (!ledger.due(target.id)) continue;

    if (await send(options.client, target.calls())) ledger.done(target.id, target.key);
    else ledger.failed(target.id);
  }

  return true;
};

const shouldSyncAfterChange = (
  { entities, registries }: LiveChange,
  watch: ReturnType<typeof createRingWatch>,
  ledger: ReturnType<typeof createLedger>,
) => {
  const moved = registries || entities.size === 0 ? [] : watch.moved(entities);

  // A Voice PE that restarted may have lost its color.
  for (const id of moved) ledger.forget(id);

  return registries || entities.size === 0 || moved.length > 0;
};

const readRingEnabled = (options: VoicePeSyncOptions, fallback: boolean) =>
  options.ring().then(
    (ring) => ring.enabled,
    (error: unknown) => {
      logger.warning('Voice PE ring choices could not be read: {error}', { error });

      return fallback;
    },
  );

/**
 * Keeps every Voice PE ring in the theme's colors while the owner has it on: when Home Assistant
 * connects, a ring appears or comes back, the theme changes, or the owner changes the choices. A
 * ring already in the right color isn't touched, and the sync's own changes start no other sync.
 */
export const createVoicePeSync = (options: VoicePeSyncOptions) => {
  const ledger = createLedger(options.retry ?? { first: 5000, max: 300_000 });
  const watch = createRingWatch(options.live);
  const schedule = options.schedule ?? later;
  let release: (() => void) | undefined;
  let cancelRetry = () => {};
  let closed = false;

  const sync = async () => {
    if (!(await syncTargets(options, ledger, watch))) return;

    cancelRetry();

    const wait = ledger.nextRetry();

    cancelRetry = wait === undefined ? () => {} : schedule(runner.schedule, wait);
  };

  const runner = createRunner(sync, options, () => !closed && release !== undefined);

  // Holds or lets go of Home Assistant's connection as the ring is switched, unless closed meanwhile.
  const apply = (enabled: boolean) => {
    if (closed) return;

    if (enabled && !release) release = options.live.retain();

    if (!enabled && release) {
      release();
      release = undefined;
      cancelRetry();
      ledger.clear();
      watch.clear();
    }

    runner.schedule();
  };

  const detach = options.live.onChange((change) => {
    if (release && shouldSyncAfterChange(change, watch, ledger)) runner.schedule();
  });

  const unwatch = options.watchTheme(runner.schedule);

  return {
    /** Reads the owner's choices again: holds Home Assistant's connection while it's on. */
    refresh: async () => apply(await readRingEnabled(options, release !== undefined)),
    close: () => {
      closed = true;
      runner.stop();
      cancelRetry();
      detach();
      unwatch();
      release?.();
      release = undefined;
    },
  };
};
