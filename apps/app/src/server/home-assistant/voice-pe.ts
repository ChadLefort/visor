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

// oxlint-disable-next-line visor/comments -- Visor firmware pulses danger on error
/** Every ring takes the accent; Visor's firmware also pulses the danger color on an error. */
type VoicePePalette = { accent: Rgb; danger: Rgb | undefined };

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

  for (const entity of entities.values()) {
    if (entity.id.startsWith('assist_satellite.') && enabledOnEsphome(entity) && entity.device) {
      voicePes.add(entity.device);
    }
  }

  return [...entities.values()]
    .filter((entity) => isRingLight(entity) && voicePes.has(entity.device ?? ''))
    .map((entity) => entity.id)
    .sort();
};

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

export const voicePePalette = (tokens: Record<string, string>): VoicePePalette | undefined => {
  const accent = rgb(tokens.accent);

  return accent && { accent, danger: rgb(tokens.danger) };
};

// oxlint-disable-next-line visor/comments -- firmware action still requires warning and info
// Firmware 26.9.0-visor.2's action still takes warning and info, which no effect reads. It keeps a
// channel's color when that channel isn't three numbers.
const firmwareData = ({ accent, danger }: VoicePePalette) =>
  danger && { accent, danger, warning: [], info: [] };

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

  if (!colored && !shows(entity, palette.accent, ring.brightness)) {
    return ring.idle === 'off' ? [turnOn, turnOff] : [turnOn];
  }

  if (ring.idle === 'off') return on ? [turnOff] : [];

  return on ? [] : [turnOn];
};

type VoicePeSyncOptions = {
  live: Pick<HomeAssistantLive, 'retain' | 'onChange' | 'connected' | 'entities' | 'registry'>;
  client: Pick<HomeAssistantClient, 'callService' | 'services'>;
  ring: () => Promise<VoicePeRing>;
  tokens: () => Promise<Record<string, string>>;
  watchTheme: (changed: () => void) => () => void;
  debounceMs?: number;
  retry?: { first: number; max: number };
};

const later = (run: () => void, ms: number) => {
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

type Target = { id: string; key: string; calls: () => HomeServiceCall[] };

const readWanted = async (options: VoicePeSyncOptions): Promise<Wanted | undefined> => {
  const ring = await options.ring();

  if (!ring.enabled || !options.live.connected()) return undefined;

  const palette = voicePePalette(await options.tokens());

  return palette ? { palette, ring } : undefined;
};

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

const createRunner = (
  job: () => Promise<void>,
  { debounceMs = 250 }: VoicePeSyncOptions,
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
      });
  };

  const schedule = () => {
    if (!active() || cancel) return;

    cancel = later(run, debounceMs);
  };

  return {
    schedule,
    stop: () => {
      cancel?.();
      cancel = undefined;
    },
  };
};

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
    reachable: () =>
      rings().filter((id) => {
        const now = reachable(live.entities().get(id));

        seen.set(id, now);

        return now;
      }),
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

const firmwareTargets = (
  actions: string[],
  ledger: ReturnType<typeof createLedger>,
  palette: VoicePePalette,
): Target[] => {
  const data = firmwareData(palette);

  if (!data) return [];

  const key = JSON.stringify(data);

  return actions.map((service) => ({
    id: service,
    key,
    calls: () =>
      ledger.applied.get(service) === key ? [] : [{ domain: 'esphome', service, data }],
  }));
};

const planTargets = async (
  options: VoicePeSyncOptions,
  ledger: ReturnType<typeof createLedger>,
  watch: ReturnType<typeof createRingWatch>,
  wanted: Wanted,
): Promise<Target[]> => {
  const key = colorKey(wanted);
  const actions = findPaletteActions(await options.client.services());
  const firmware = firmwareTargets(actions, ledger, wanted.palette);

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

export const createVoicePeSync = (options: VoicePeSyncOptions) => {
  const ledger = createLedger(options.retry ?? { first: 5000, max: 300_000 });
  const watch = createRingWatch(options.live);
  let release: (() => void) | undefined;
  let cancelRetry = () => {};
  let closed = false;

  const sync = async () => {
    if (!(await syncTargets(options, ledger, watch))) return;

    cancelRetry();

    const wait = ledger.nextRetry();

    cancelRetry = wait === undefined ? () => {} : later(runner.schedule, wait);
  };

  const runner = createRunner(sync, options, () => !closed && release !== undefined);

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
