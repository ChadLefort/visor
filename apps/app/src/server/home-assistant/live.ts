import { getLogger } from '@logtape/logtape';
import { ObjectOrEmptySchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import type { HomeAssistantConfig } from './config';
import { EMPTY_REGISTRY, parseRegistry } from './registry';
import type { Registry } from './registry';
import { openHomeSocket, text } from './socket';
import type { HomeSocket } from './socket';

const logger = getLogger(['visor', 'home-assistant', 'live']);

export type LiveEntity = { state: string; attributes: Record<string, unknown>; changedAt?: number };

export type LiveChange = { entities: ReadonlySet<string>; registries: boolean; connected: boolean };

type Registries = {
  areas: Map<string, string>;
  areaIcons: Map<string, string>;
  entityAreas: Map<string, string>;
};

/**
 * Work on one connection, like a subscription of its own: started once the connection's first
 * states arrive, and given back what ends it.
 */
type LiveSession = (socket: HomeSocket) => Promise<() => void>;

type Attached = { session: LiveSession; end: () => void };

export type LiveOptions = {
  config: () => Promise<HomeAssistantConfig>;
  WebSocket?: typeof WebSocket;
  backoff?: { first: number; max: number };
  idleMs?: number;
  /** How often Visor pings Home Assistant; a ping still unanswered at the next one drops it. */
  heartbeatMs?: number;
  commandMs?: number;
};

const REGISTRY_EVENTS = [
  'area_registry_updated',
  'entity_registry_updated',
  'device_registry_updated',
] as const;

const StateSchema = z.catch(
  z.object({ s: z.optional(z.unknown()), a: ObjectOrEmptySchema, lc: z.optional(z.unknown()) }),
  { a: {} },
);

const EntityEventSchema = z.object({
  a: z.catch(z.record(z.string(), StateSchema), {}),
  c: z.catch(
    z.record(
      z.string(),
      z.catch(
        z.object({
          '+': StateSchema,
          '-': z.catch(z.object({ a: z.catch(z.array(z.unknown()), []) }), { a: [] }),
        }),
        { '+': { a: {} }, '-': { a: [] } },
      ),
    ),
    {},
  ),
  r: z.catch(z.array(z.unknown()), []),
});

const AreasSchema = z.catch(
  z.array(
    z.catch(
      z.object({
        area_id: z.optional(z.unknown()),
        name: z.optional(z.unknown()),
        icon: z.optional(z.unknown()),
      }),
      {},
    ),
  ),
  [],
);

const ConfigSchema = z.catch(
  z.object({
    unit_system: z.catch(z.object({ temperature: z.optional(z.unknown()) }), {}),
  }),
  { unit_system: {} },
);

// Home Assistant times states in seconds.
const changedAt = (state: { lc?: unknown }) =>
  typeof state.lc === 'number' ? state.lc * 1000 : undefined;

const scalarText = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : undefined;

/**
 * `subscribe_entities` sends whole states under `a`, differences under `c` (`+` sets, `-` removes
 * attributes) and removed entities under `r`.
 */
export const applyEntityEvent = (
  entities: Map<string, LiveEntity>,
  event: Record<string, unknown>,
): Set<string> => {
  const changed = new Set<string>();
  const { a: added, c: changes, r: removed } = z.parse(EntityEventSchema, event);

  for (const [id, state] of Object.entries(added)) {
    entities.set(id, {
      state: scalarText(state.s) ?? 'unknown',
      attributes: state.a,
      changedAt: changedAt(state),
    });
    changed.add(id);
  }

  for (const [id, { '+': plus, '-': minus }] of Object.entries(changes)) {
    const known = entities.get(id);

    if (!known) continue;

    const attributes = { ...known.attributes, ...plus.a };

    for (const key of minus.a) delete attributes[String(key)];

    entities.set(id, {
      state: plus.s === undefined ? known.state : (scalarText(plus.s) ?? ''),
      attributes,
      changedAt: changedAt(plus) ?? known.changedAt,
    });
    changed.add(id);
  }

  for (const id of removed) {
    if (entities.delete(String(id))) changed.add(String(id));
  }

  return changed;
};

export const resolveAreas = (areaList: unknown, registry: Registry): Registries => {
  const areas = new Map<string, string>();
  const areaIcons = new Map<string, string>();

  for (const area of z.parse(AreasSchema, areaList)) {
    const id = text(area.area_id);
    const icon = text(area.icon);

    if (id) areas.set(id, text(area.name) ?? id);

    if (id && icon) areaIcons.set(id, icon);
  }

  const entityAreas = new Map<string, string>();

  for (const { id, area: own, device } of registry.entities.values()) {
    const area = own ?? (device ? registry.devices.get(device)?.area : undefined);

    if (area && areas.has(area)) entityAreas.set(id, area);
  }

  return { areas, areaIcons, entityAreas };
};

const runSession = (session: LiveSession, socket: HomeSocket) => {
  let ended = false;
  let end = () => {};

  session(socket).then(
    (stop) => {
      if (ended) stop();
      else end = stop;
    },
    (error: unknown) => {
      logger.warning('A Home Assistant subscription could not start: {error}', { error });
    },
  );

  return () => {
    ended = true;
    end();
  };
};

/** What Visor knows of the home, kept while Home Assistant is away so the frame shows it stale. */
const createHomeState = () => {
  const listeners = new Set<(change: LiveChange) => void>();
  const sessions = new Set<Attached>();

  const state = {
    entities: new Map<string, LiveEntity>(),
    registries: {
      areas: new Map<string, string>(),
      areaIcons: new Map<string, string>(),
      entityAreas: new Map<string, string>(),
    },
    registry: EMPTY_REGISTRY,
    unit: undefined as string | undefined,
    connected: false,
    synced: Promise.withResolvers<void>(),
    socket: undefined as HomeSocket | undefined,
    sessions,
    listeners,
    emit: (change: Partial<LiveChange>) => {
      const full = {
        entities: new Set<string>(),
        registries: false,
        connected: state.connected,
        ...change,
      };

      for (const listener of listeners) listener(full);
    },
    setConnected: (next: boolean) => {
      if (state.connected === next) return;

      state.connected = next;

      if (next) state.synced.resolve();
      else {
        state.synced = Promise.withResolvers();
        state.socket = undefined;

        for (const attached of sessions) {
          attached.end();
          attached.end = () => {};
        }
      }

      state.emit({});
    },
  };

  return state;
};

type HomeState = ReturnType<typeof createHomeState>;

const loadRegistries = async (socket: HomeSocket, home: HomeState) => {
  const [areas, entities, devices] = await Promise.all([
    socket.command({ type: 'config/area_registry/list' }),
    socket.command({ type: 'config/entity_registry/list' }),
    socket.command({ type: 'config/device_registry/list' }),
  ]);

  home.registry = parseRegistry(entities, devices);
  home.registries = resolveAreas(areas, home.registry);
  home.emit({ registries: true });
};

const follow = async (socket: HomeSocket, home: HomeState) => {
  const config = z.parse(ConfigSchema, await socket.command({ type: 'get_config' }));

  home.unit = text(config.unit_system.temperature);
  await loadRegistries(socket, home);

  // Registry edits come in bursts while the owner rearranges the home.
  let timer: ReturnType<typeof setTimeout> | undefined;

  const reread = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      loadRegistries(socket, home).catch((error: unknown) => {
        logger.warning('Home Assistant areas could not be read: {error}', { error });
      });
    }, 1000);
  };

  await Promise.all(
    REGISTRY_EVENTS.map((event_type) =>
      socket.subscribe({ type: 'subscribe_events', event_type }, reread),
    ),
  );

  await socket.subscribe({ type: 'subscribe_entities' }, (event) => {
    const changed = applyEntityEvent(home.entities, event);

    if (home.socket !== socket) {
      home.socket = socket;

      for (const attached of home.sessions) attached.end = runSession(attached.session, socket);
    }

    home.setConnected(true);

    if (changed.size) home.emit({ entities: changed });
  });

  return () => clearTimeout(timer);
};

type FollowedSocketOptions = {
  options: LiveOptions;
  home: HomeState;
  url: string;
  token: string;
  onFollowing: (socket: HomeSocket, stop: () => void) => void;
  onClosed: (socket: HomeSocket, rejected: boolean) => void;
};

const openFollowedSocket = ({
  options,
  home,
  url,
  token,
  onFollowing,
  onClosed,
}: FollowedSocketOptions) => {
  const current = openHomeSocket({
    url,
    token,
    WebSocket: options.WebSocket ?? WebSocket,
    heartbeatMs: options.heartbeatMs ?? 30_000,
    commandMs: options.commandMs ?? 20_000,
    onReady: () => {
      follow(current, home)
        .then((stop) => onFollowing(current, stop))
        .catch((error: unknown) => {
          logger.warning('Home Assistant could not be followed: {error}', { error });
          current.close();
        });
    },
    onClose: (rejected) => onClosed(current, rejected),
  });

  return current;
};

const createBackoff = ({ first, max }: { first: number; max: number }, onRetry: () => void) => {
  let wait = first;
  let timer: ReturnType<typeof setTimeout> | undefined;

  return {
    schedule: () => {
      if (timer) return;

      logger.info('Home Assistant is away; trying again in {seconds} s.', { seconds: wait / 1000 });
      timer = setTimeout(() => {
        timer = undefined;
        onRetry();
      }, wait);
      wait = Math.min(wait * 2, max);
    },
    reset: () => {
      wait = first;
    },
    toMax: () => {
      wait = max;
    },
    cancel: () => {
      clearTimeout(timer);
      timer = undefined;
      wait = first;
    },
  };
};

const createReconnecting = (options: LiveOptions, home: HomeState, wanted: () => boolean) => {
  let socket: HomeSocket | undefined;
  let stopFollowing = () => {};

  const backoff = createBackoff(options.backoff ?? { first: 1000, max: 60_000 }, () => {
    void open();
  });

  const onFollowing = (current: HomeSocket, stop: () => void) => {
    if (socket !== current) return stop();

    stopFollowing = stop;
    backoff.reset();
  };

  const onClosed = (current: HomeSocket, rejected: boolean) => {
    if (socket !== current) return;

    if (rejected) logger.warning('Home Assistant rejected the access token.');

    socket = undefined;
    stopFollowing();
    stopFollowing = () => {};
    home.setConnected(false);

    if (rejected) backoff.toMax();

    if (wanted()) backoff.schedule();
  };

  const open = async () => {
    if (!wanted() || socket) return;

    const { url, token } = await options
      .config()
      .catch(() => ({ url: undefined, token: undefined }));

    if (!url || !token || !wanted() || socket) return;

    socket = openFollowedSocket({ options, home, url, token, onFollowing, onClosed });
  };

  const stop = () => {
    backoff.cancel();
    stopFollowing();

    const ending = socket;

    socket = undefined;
    ending?.close();
    home.setConnected(false);
  };

  return { open, stop };
};

const createHomeView = (home: HomeState) => ({
  entities: (): ReadonlyMap<string, LiveEntity> => home.entities,
  areas: (): ReadonlyMap<string, string> => home.registries.areas,
  area: (entityId: string) => home.registries.entityAreas.get(entityId),
  areaIcon: (areaId: string) => home.registries.areaIcons.get(areaId),
  temperatureUnit: () => home.unit,
  registry: (): Registry => home.registry,
  connected: () => home.connected,
  command: (message: Record<string, unknown>) => {
    if (!home.socket) return Promise.reject(new Error('Home Assistant is not connected.'));

    return home.socket.command(message);
  },
  attach: (session: LiveSession) => {
    const attached: Attached = {
      session,
      end: home.socket ? runSession(session, home.socket) : () => {},
    };

    home.sessions.add(attached);

    return () => {
      if (home.sessions.delete(attached)) attached.end();
    };
  },
  onChange: (listener: (change: LiveChange) => void) => {
    home.listeners.add(listener);

    return () => void home.listeners.delete(listener);
  },
});

const resetHomeState = (home: HomeState) => {
  home.entities.clear();
  home.registries = { areas: new Map(), areaIcons: new Map(), entityAreas: new Map() };
  home.registry = EMPTY_REGISTRY;
  home.emit({ registries: true });
};

const createIdleRetainer = (idleMs: number) => {
  let holders = 0;
  let closed = false;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;

  return {
    wanted: () => !closed && (holders > 0 || idleTimer !== undefined),
    retain: (onOpen: () => void, onIdle: () => void) => {
      let held = true;

      holders++;
      clearTimeout(idleTimer);
      idleTimer = undefined;
      onOpen();

      return () => {
        if (!held) return;

        held = false;
        holders--;

        if (holders > 0 || closed) return;

        idleTimer = setTimeout(() => {
          idleTimer = undefined;

          if (holders === 0) onIdle();
        }, idleMs);
      };
    },
    close: () => {
      closed = true;
      clearTimeout(idleTimer);
      idleTimer = undefined;
    },
  };
};

export const createHomeAssistantLive = (options: LiveOptions) => {
  const home = createHomeState();
  const retainer = createIdleRetainer(options.idleMs ?? 60_000);
  const { open, stop } = createReconnecting(options, home, retainer.wanted);

  const retain = () =>
    retainer.retain(() => {
      void open();
    }, stop);

  return {
    ...createHomeView(home),
    retain,
    ready: async (timeoutMs = 5000) => {
      const { url, token } = await options.config();

      if (!url || !token) return;

      const free = retain();

      await Promise.race([home.synced.promise, Bun.sleep(timeoutMs)]).finally(free);
    },
    reload: () => {
      stop();
      resetHomeState(home);
      void open();
    },
    close: () => {
      retainer.close();
      stop();
      home.listeners.clear();
      home.sessions.clear();
    },
  };
};

export type HomeAssistantLive = ReturnType<typeof createHomeAssistantLive>;
