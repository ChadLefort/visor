import { getLogger } from '@logtape/logtape';
import { list, record } from '@visor/shared/json-shape';

import type { HomeAssistantConfig } from './config';
import { EMPTY_REGISTRY, parseRegistry, type Registry } from './registry';
import { type HomeSocket, openHomeSocket, text } from './socket';

const logger = getLogger(['visor', 'home-assistant', 'live']);

/** One entity as Home Assistant's websocket last described it. */
export type LiveEntity = { state: string; attributes: Record<string, unknown>; changedAt?: number };

/** What changed: these entities, the registries (areas), or whether Visor is connected. */
export type LiveChange = { entities: ReadonlySet<string>; registries: boolean; connected: boolean };

type Registries = {
  areas: Map<string, string>;
  /** Each area's own icon in Home Assistant, like `mdi:sofa`, when it has one. */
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
  /** Waits between attempts, doubling from `first` up to `max`. */
  backoff?: { first: number; max: number };
  /** How long the connection stays open after the last one needing it lets go. */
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

// Home Assistant times states in seconds.
const changedAt = (state: Record<string, unknown>) =>
  typeof state.lc === 'number' ? state.lc * 1000 : undefined;

/**
 * `subscribe_entities` sends whole states under `a`, differences under `c` (`+` sets, `-` removes
 * attributes) and removed entities under `r`.
 */
export const applyEntityEvent = (
  entities: Map<string, LiveEntity>,
  event: Record<string, unknown>,
): Set<string> => {
  const changed = new Set<string>();

  for (const [id, raw] of Object.entries(record(event.a))) {
    const state = record(raw);

    entities.set(id, {
      state: String(state.s ?? 'unknown'),
      attributes: record(state.a),
      changedAt: changedAt(state),
    });
    changed.add(id);
  }

  for (const [id, raw] of Object.entries(record(event.c))) {
    const known = entities.get(id);

    if (!known) continue;

    const plus = record(record(raw)['+']);
    const minus = record(record(raw)['-']);
    const attributes = { ...known.attributes, ...record(plus.a) };

    for (const key of Array.isArray(minus.a) ? minus.a : []) delete attributes[String(key)];

    entities.set(id, {
      state: plus.s === undefined ? known.state : String(plus.s),
      attributes,
      changedAt: changedAt(plus) ?? known.changedAt,
    });
    changed.add(id);
  }

  for (const id of Array.isArray(event.r) ? event.r : []) {
    if (entities.delete(String(id))) changed.add(String(id));
  }

  return changed;
};

/** Each entity's area: its own, or else its device's. */
export const resolveAreas = (areaList: unknown, registry: Registry): Registries => {
  const areas = new Map<string, string>();
  const areaIcons = new Map<string, string>();

  for (const area of list(areaList)) {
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

// Starts a session, ending it as soon as it's ready if the connection went first.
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
    registries: { areas: new Map(), areaIcons: new Map(), entityAreas: new Map() } as Registries,
    registry: EMPTY_REGISTRY,
    unit: undefined as string | undefined,
    connected: false,
    synced: Promise.withResolvers<void>(),
    /** The connection whose states arrived, which sessions run on. */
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

// Reads the home's unit and areas, then follows registry edits and every entity's state.
const follow = async (socket: HomeSocket, home: HomeState) => {
  const config = record(await socket.command({ type: 'get_config' }));

  home.unit = text(record(config.unit_system).temperature);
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

    // The first states: what sessions need to know is here now.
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

// One socket at a time while `wanted`, opened again with doubling waits whenever it drops.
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

    // Not set up: there's nothing to follow until the owner saves a token.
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
  /** An area's own icon in Home Assistant, like `mdi:sofa`. */
  areaIcon: (areaId: string) => home.registries.areaIcons.get(areaId),
  temperatureUnit: () => home.unit,
  /** The device and entity registries, for what needs more than areas; replaced, never changed. */
  registry: (): Registry => home.registry,
  connected: () => home.connected,
  /** One request on the open connection; refused while Home Assistant isn't connected. */
  command: (message: Record<string, unknown>) => {
    if (!home.socket) return Promise.reject(new Error('Home Assistant is not connected.'));

    return home.socket.command(message);
  },
  /**
   * Runs `session` on each connection once its states arrive, ending it when that connection
   * ends or the returned function is called. It doesn't keep the connection open; `retain` does.
   */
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

/**
 * Home Assistant's websocket API, open only while something retains it: every entity's state, the
 * area each one is in, and the home's temperature unit. It reconnects with backoff.
 */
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
    /** Keeps the connection open until the returned function lets go, and a minute after. */
    retain,
    /** Connects if needed and waits for the first states, or `timeoutMs`, whichever comes first. */
    ready: async (timeoutMs = 5000) => {
      const { url, token } = await options.config();

      if (!url || !token) return;

      const free = retain();

      await Promise.race([home.synced.promise, Bun.sleep(timeoutMs)]).finally(free);
    },
    /** The address or token changed: start over with the saved ones. */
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
