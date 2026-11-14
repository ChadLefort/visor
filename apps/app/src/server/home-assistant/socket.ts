// One connection to Home Assistant's websocket API: authentication, numbered commands, event
// subscriptions and a heartbeat. Reconnecting is the caller's job.

// Bun's client socket can drop a connection without the closing handshake, which a dead link never
// answers; the DOM types don't declare it.
type Terminable = WebSocket & { terminate?: () => void };

export type HomeSocketOptions = {
  url: string;
  token: string;
  WebSocket: typeof WebSocket;
  /** How often Visor pings, and how long it waits to be let in before giving up. */
  heartbeatMs: number;
  commandMs: number;
  onReady: () => void;
  /**
   * Called once, when the socket closes, fails, isn't let in within `heartbeatMs`, or misses a pong.
   * The caller may connect again at once; this socket is already being torn down.
   */
  onClose: (rejected: boolean) => void;
};

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };

export const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

export const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

export const websocketUrl = (url: string) => {
  const address = new URL('/api/websocket', url);

  address.protocol = address.protocol === 'https:' ? 'wss:' : 'ws:';

  return address.href;
};

const parse = (data: unknown): Record<string, unknown>[] => {
  try {
    const parsed: unknown = JSON.parse(String(data));

    return (Array.isArray(parsed) ? parsed : [parsed]).map(record);
  } catch {
    // Home Assistant only sends JSON; anything else is ignored rather than ending the connection.
    return [];
  }
};

// Numbered requests and their answers, each given up after `commandMs`.
const createCommands = (send: (message: Record<string, unknown>) => void, commandMs: number) => {
  const pending = new Map<number, Pending>();
  let next = 0;
  let ended = false;

  return {
    id: () => ++next,
    command: (message: Record<string, unknown>, id = ++next) =>
      new Promise<unknown>((resolve, reject) => {
        if (ended) return reject(new Error('Home Assistant went away.'));

        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`Home Assistant did not answer ${String(message.type)}.`));
        }, commandMs);

        const done = () => clearTimeout(timer);

        pending.set(id, {
          resolve: (value) => (done(), resolve(value)),
          reject: (error) => (done(), reject(error)),
        });
        send({ ...message, id });
      }),
    settle: (message: Record<string, unknown>) => {
      const id = typeof message.id === 'number' ? message.id : -1;
      const waiting = pending.get(id);

      if (!waiting) return;

      pending.delete(id);

      if (message.success === false)
        waiting.reject(
          new Error(text(record(message.error).message) ?? 'Home Assistant refused it.'),
        );
      else waiting.resolve(message.result);
    },
    end: () => {
      ended = true;

      for (const waiting of pending.values())
        waiting.reject(new Error('Home Assistant went away.'));

      pending.clear();
    },
  };
};

export const openHomeSocket = (options: HomeSocketOptions) => {
  const socket: Terminable = new options.WebSocket(websocketUrl(options.url));
  const send = (message: Record<string, unknown>) => socket.send(JSON.stringify(message));
  const commands = createCommands(send, options.commandMs);
  const subscriptions = new Map<number, (event: Record<string, unknown>) => void>();
  let pinged = false;
  let rejected = false;
  let ended = false;
  let heartbeat: ReturnType<typeof setInterval> | undefined;

  // Doesn't wait for `close`: on a dead link it may never come, and the caller would never retry.
  const end = () => {
    if (ended) return;

    ended = true;
    clearTimeout(admission);
    clearInterval(heartbeat);
    commands.end();
    options.onClose(rejected);

    try {
      if (socket.terminate) socket.terminate();
      else socket.close();
    } catch {
      // Already closed or never opened; either way it's gone.
    }
  };

  // A server that accepts the connection but never lets Visor in is as gone as one that's down.
  const admission = setTimeout(end, options.heartbeatMs);

  const startHeartbeat = () => {
    heartbeat = setInterval(() => {
      // An unanswered ping means the connection died without closing, as Wi-Fi drops do.
      if (pinged) return end();

      pinged = true;
      send({ type: 'ping', id: commands.id() });
    }, options.heartbeatMs);
  };

  const handle = (message: Record<string, unknown>) => {
    switch (message.type) {
      case 'auth_required':
        return send({ type: 'auth', access_token: options.token });
      case 'auth_ok':
        clearTimeout(admission);
        startHeartbeat();

        return options.onReady();
      case 'auth_invalid':
        rejected = true;

        return end();
      case 'pong':
        pinged = false;

        return;
      case 'result':
        return commands.settle(message);
      case 'event':
        return subscriptions.get(Number(message.id))?.(record(message.event));
    }
  };

  socket.addEventListener('message', (event) => parse(event.data).forEach(handle));
  socket.addEventListener('close', end);
  socket.addEventListener('error', end);

  return {
    command: (message: Record<string, unknown>) => commands.command(message),
    /**
     * Listens before asking, so the first event can't arrive unheard. Resolves to what stops it,
     * which tells Home Assistant too while the connection lasts.
     */
    subscribe: async (
      message: Record<string, unknown>,
      listener: (event: Record<string, unknown>) => void,
    ) => {
      const id = commands.id();

      subscriptions.set(id, listener);

      try {
        await commands.command(message, id);
      } catch (error) {
        subscriptions.delete(id);
        throw error;
      }

      return () => {
        if (!subscriptions.delete(id) || ended) return;

        commands.command({ type: 'unsubscribe_events', subscription: id }).catch(() => {
          // The connection is ending; Home Assistant drops its subscriptions with it.
        });
      };
    },
    close: end,
  };
};

export type HomeSocket = ReturnType<typeof openHomeSocket>;
