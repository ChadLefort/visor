import type { ServerWebSocket } from 'bun';

import type { HomeAssistantLive } from './live';

/** A state the way `subscribe_entities` sends it: `s` state, `a` attributes, `lc` seconds. */
export type FakeState = { s: string; a: Record<string, unknown>; lc?: number };

export const FAKE_TOKEN = 't'.repeat(40);

type Registry = Record<string, unknown>[];

export type FakeForecastType = 'hourly' | 'daily';

export type FakeHomeOptions = {
  states?: Record<string, FakeState>;
  areas?: Registry;
  entities?: Registry;
  devices?: Registry;
  unit?: string;
  /** Ignores pings, like a connection that died without closing. */
  silent?: boolean;
  /** Each weather forecast, as `weather/subscribe_forecast` and `weather.get_forecasts` give it. */
  forecasts?: Partial<Record<FakeForecastType, Record<string, unknown>[]>>;
  /** Refuses `weather/subscribe_forecast`, like a Home Assistant without it. */
  noForecastSubscribe?: boolean;
  /**
   * Answers more commands, before the fake's own: true when it took the message. `send` writes to
   * the socket the message came on.
   */
  commands?: (message: Record<string, unknown>, send: (message: unknown) => void) => boolean;
  /** `recorder/statistics_during_period` rows per statistic id, like `{ start, mean }`. */
  statistics?: Record<string, Record<string, unknown>[]>;
  /** `history/history_during_period` rows per entity, compressed like `{ s, a, lu }`. */
  history?: Record<string, Record<string, unknown>[]>;
};

type Message = {
  id?: number;
  type?: string;
  access_token?: string;
  event_type?: string;
  entity_id?: string;
  forecast_type?: FakeForecastType;
  domain?: string;
  service?: string;
  service_data?: { type?: FakeForecastType };
  target?: { entity_id?: string };
  return_response?: boolean;
  subscription?: number;
  statistic_ids?: string[];
  entity_ids?: string[];
  period?: string;
  minimal_response?: boolean;
  no_attributes?: boolean;
};

type Forecasts = ReturnType<typeof createForecasts>;

// Weather forecasts both ways Home Assistant offers them: followed, or asked for once.
const createForecasts = (options: FakeHomeOptions) => {
  const forecasts = structuredClone(options.forecasts ?? {});
  let followers = new Map<number, { socket: ServerWebSocket<unknown>; type: FakeForecastType }>();

  return {
    followers: () => followers.size,
    subscribe: (socket: ServerWebSocket<unknown>, message: Message) => {
      const type = message.forecast_type ?? 'daily';

      if (options.noForecastSubscribe) return false;

      followers.set(message.id ?? 0, { socket, type });
      socket.send(JSON.stringify({ id: message.id, type: 'result', success: true, result: null }));
      socket.send(
        JSON.stringify({
          id: message.id,
          type: 'event',
          event: { type, forecast: forecasts[type] ?? null },
        }),
      );

      return true;
    },
    unsubscribe: (id: number | undefined) => followers.delete(id ?? -1),
    /** `weather.get_forecasts` with `return_response`, keyed by the entity asked about. */
    response: (message: Message) => ({
      context: { id: 'fake' },
      response: {
        [message.target?.entity_id ?? '']: {
          forecast: forecasts[message.service_data?.type ?? 'daily'] ?? [],
        },
      },
    }),
    /** A new forecast, sent to whoever follows that type. */
    push: (type: FakeForecastType, forecast: Record<string, unknown>[]) => {
      forecasts[type] = forecast;

      for (const [id, follower] of followers)
        if (follower.type === type)
          follower.socket.send(JSON.stringify({ id, type: 'event', event: { type, forecast } }));
    },
    drop: (socket?: ServerWebSocket<unknown>) => {
      followers = new Map(
        [...followers].filter(([, follower]) => socket && follower.socket !== socket),
      );
    },
  };
};

// The weather commands, answered when the message is one; `false` when it isn't.
const handleWeather = (
  forecasts: Forecasts,
  socket: ServerWebSocket<unknown>,
  message: Message,
  result: (value: unknown) => void,
) => {
  if (message.type === 'weather/subscribe_forecast') return forecasts.subscribe(socket, message);

  if (message.type === 'unsubscribe_events' && forecasts.unsubscribe(message.subscription)) {
    result(null);

    return true;
  }

  const asksForecast =
    message.type === 'call_service' &&
    message.domain === 'weather' &&
    message.service === 'get_forecasts' &&
    message.return_response === true;

  if (asksForecast) result(forecasts.response(message));

  return asksForecast;
};

/**
 * Answers like Home Assistant's websocket API on a local port: authentication, `get_config`, the
 * three registries, `subscribe_events` and `subscribe_entities`. Nothing leaves this machine.
 */
export const startFakeHome = (options: FakeHomeOptions = {}) => {
  const states = structuredClone(options.states ?? {});
  const sockets = new Set<ServerWebSocket<unknown>>();
  const received: Message[] = [];
  const forecasts = createForecasts(options);
  let entitiesIds = new Map<ServerWebSocket<unknown>, number>();
  let connections = 0;

  const send = (socket: ServerWebSocket<unknown>, message: unknown) =>
    socket.send(JSON.stringify(message));

  const result = (socket: ServerWebSocket<unknown>, id: number | undefined, value: unknown) =>
    send(socket, { id, type: 'result', success: true, result: value });

  // Only the ids asked about, as the recorder answers.
  const only = (rows: Record<string, unknown> | undefined, ids: string[] = []) =>
    Object.fromEntries(ids.flatMap((id) => (rows?.[id] ? [[id, rows[id]]] : [])));

  const RESULTS: Record<string, (message: Message) => unknown> = {
    get_config: () => ({ unit_system: { temperature: options.unit ?? '°F' } }),
    'config/area_registry/list': () => options.areas ?? [],
    'config/entity_registry/list': () => options.entities ?? [],
    'config/device_registry/list': () => options.devices ?? [],
    subscribe_events: () => null,
    'recorder/statistics_during_period': (message) =>
      only(options.statistics, message.statistic_ids),
    'history/history_during_period': (message) => only(options.history, message.entity_ids),
  };

  const handle = (socket: ServerWebSocket<unknown>, message: Message) => {
    received.push(message);

    if (message.type === 'auth') {
      if (message.access_token === FAKE_TOKEN) return send(socket, { type: 'auth_ok' });

      send(socket, { type: 'auth_invalid', message: 'Invalid access token' });

      return socket.close();
    }

    if (message.type === 'ping')
      return options.silent ? undefined : send(socket, { id: message.id, type: 'pong' });

    if (message.type === 'subscribe_entities') {
      entitiesIds.set(socket, message.id ?? 0);
      result(socket, message.id, null);

      return send(socket, { id: message.id, type: 'event', event: { a: states } });
    }

    if (options.commands?.(message, (reply) => send(socket, reply))) return;

    if (handleWeather(forecasts, socket, message, (value) => result(socket, message.id, value)))
      return;

    const answer = RESULTS[message.type ?? ''];

    if (answer) return result(socket, message.id, answer(message));

    send(socket, { id: message.id, type: 'result', success: false, error: { message: 'Unknown' } });
  };

  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: (request, bun) =>
      new URL(request.url).pathname === '/api/websocket' && bun.upgrade(request)
        ? undefined
        : new Response('Not found', { status: 404 }),
    websocket: {
      open: (socket) => {
        connections++;
        sockets.add(socket);
        send(socket, { type: 'auth_required' });
      },
      message: (socket, data) => {
        handle(socket, JSON.parse(String(data)) as Message);
      },
      close: (socket) => {
        sockets.delete(socket);
        entitiesIds.delete(socket);
        forecasts.drop(socket);
      },
    },
  });

  // Sends an entity event to every follower, applying it to the fake's own states as well.
  const push = (event: {
    a?: Record<string, FakeState>;
    c?: Record<string, unknown>;
    r?: string[];
  }) => {
    Object.assign(states, event.a);

    for (const [socket, id] of entitiesIds) send(socket, { id, type: 'event', event });
  };

  return {
    url: `http://127.0.0.1:${server.port}`,
    received,
    connections: () => connections,
    open: () => sockets.size,
    push,
    /** A new forecast for every follower of that type, and for whoever asks after. */
    forecast: forecasts.push,
    /** How many forecast subscriptions are open. */
    forecastFollowers: forecasts.followers,
    /** A state change, as Home Assistant sends one: the new state and when it changed. */
    change: (
      id: string,
      state: string,
      attributes: Record<string, unknown> = {},
      lc = Date.now() / 1000,
    ) => push({ c: { [id]: { '+': { s: state, a: attributes, lc } } } }),
    /** Every connection drops, as when Home Assistant restarts. */
    drop: () => {
      for (const socket of sockets) socket.close();

      entitiesIds = new Map();
      forecasts.drop();
    },
    stop: () => server.stop(true),
  };
};

export type FakeHome = ReturnType<typeof startFakeHome>;

/**
 * Resolves once `live` has told its listeners of a change to `entityId`. Listeners hear a change in
 * the order they subscribed and at once, so whatever subscribed first has handled it by then: the
 * positive sentinel before checking that a change did nothing.
 */
export const changeHeard = (live: Pick<HomeAssistantLive, 'onChange'>, entityId: string) =>
  new Promise<void>((resolve) => {
    const stop = live.onChange(({ entities }) => {
      if (!entities.has(entityId)) return;

      stop();
      resolve();
    });
  });

// One unmasked text frame from server to client, short enough for a 16-bit length.
const textFrame = (message: unknown) => {
  const payload = Buffer.from(JSON.stringify(message));

  const header =
    payload.length < 126
      ? Buffer.from([0x81, payload.length])
      : Buffer.from([0x81, 126, payload.length >> 8, payload.length & 0xff]);

  return Buffer.concat([header, payload]);
};

/**
 * A raw socket that accepts the websocket upgrade and then stops answering anything, closing
 * frames included, like a home whose link died. With `admit`, it first lets Visor in.
 */
export const startStalledHome = ({ admit = false } = {}) => {
  let connections = 0;

  const server = Bun.listen<{ upgraded: boolean }>({
    hostname: '127.0.0.1',
    port: 0,
    socket: {
      open: (socket) => {
        socket.data = { upgraded: false };
      },
      data: (socket, data) => {
        if (socket.data.upgraded) return;

        const key = /sec-websocket-key: *(\S+)/i.exec(data.toString())?.[1];

        if (!key) return;

        socket.data.upgraded = true;
        connections++;

        const accept = new Bun.CryptoHasher('sha1')
          .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
          .digest('base64');

        socket.write(
          `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
        );

        // Lets Visor in without waiting for its token, then never says another word.
        if (admit)
          socket.write(
            Buffer.concat([textFrame({ type: 'auth_required' }), textFrame({ type: 'auth_ok' })]),
          );
      },
    },
  });

  return {
    url: `http://127.0.0.1:${server.port}`,
    connections: () => connections,
    stop: () => server.stop(true),
  };
};
