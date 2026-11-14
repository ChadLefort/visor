import { dirname, join } from 'node:path';

import { getLogger } from '@logtape/logtape';

import { freePort } from '@/lib/ports.server';
import { killWithGrace } from '@/lib/process-termination.server';

const logger = getLogger(['visor', 'devices', 'hub']);

/** A running expo-device-hub: where it listens on loopback, and the token its every route needs. */
export type Hub = { origin: string; token: string };

const READY_TIMEOUT = 30_000;
const KILL_GRACE = 3000;
/** How long the hub outlives the last device view, so switching chats doesn't restart it. */
const IDLE_STOP = 60_000;

// The hub's startup link carries its session token; the token itself never reaches a log.
const TOKEN = /\?token=([A-Za-z0-9._~-]+)/;

const hubPackage = () => Bun.resolveSync('expo-device-hub/package.json', import.meta.dir);

/** The pinned hub, from the checkout's or the app's node_modules, run by the Bun that runs Visor. */
const hubCommand = () => [process.execPath, join(dirname(hubPackage()), 'dist/server/cli.mjs')];

export const hubVersion = async () => {
  try {
    const metadata: unknown = await Bun.file(hubPackage()).json();

    return typeof metadata === 'object' && metadata && 'version' in metadata
      ? String(metadata.version)
      : 'unknown';
  } catch {
    return 'not installed';
  }
};

// Reads the hub's stdout until the startup link names its token, and drains it after.
const readToken = async (stdout: ReadableStream<Uint8Array>, signal: AbortSignal) => {
  const reader = stdout.getReader();
  const decoder = new TextDecoder();
  let text = '';

  signal.addEventListener('abort', () => void reader.cancel().catch(() => {}), { once: true });

  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    text += decoder.decode(chunk.value, { stream: true });

    const token = TOKEN.exec(text)?.[1];

    if (token) {
      void (async () => {
        // The hub prints its own diagnostics, which nobody reads; the pipe mustn't fill.
        while (!(await reader.read().catch(() => ({ done: true }))).done);
      })();

      return token;
    }
  }

  throw new Error('The device hub stopped before it was ready.');
};

type HubOptions = {
  command?: () => string[];
  /** Arguments after the command, like `--platform ios` when there's no Android SDK. */
  args: () => string[];
  env: () => Record<string, string>;
  idleStop?: number;
};

type Running = { hub: Hub; process: Bun.Subprocess };

/**
 * Starts the hub on loopback the first time a device view needs it, and stops it a minute after the
 * last view lets go. Views hold it with `hold`; a hub that exits on its own starts again next time.
 */
export const createHubSupervisor = ({
  command = hubCommand,
  args,
  env,
  idleStop = IDLE_STOP,
}: HubOptions) => {
  let starting: Promise<Running> | undefined;
  let holds = 0;
  let idle: ReturnType<typeof setTimeout> | undefined;

  const stop = () => {
    const current = starting;

    starting = undefined;
    clearTimeout(idle);
    idle = undefined;

    void current?.then(
      ({ process }) =>
        killWithGrace((signal) => process.exitCode === null && process.kill(signal), KILL_GRACE),
      () => {},
    );
  };

  const scheduleStop = () => {
    clearTimeout(idle);
    idle = holds > 0 ? undefined : setTimeout(stop, idleStop);
    idle?.unref();
  };

  const launch = async (): Promise<Running> => {
    const port = freePort();

    const child = Bun.spawn(
      [...command(), '--host', '127.0.0.1', '--port', String(port), '--require-token', ...args()],
      { env: env(), stdin: 'ignore', stdout: 'pipe', stderr: 'ignore' },
    );

    const timeout = AbortSignal.timeout(READY_TIMEOUT);
    // The hub outlives nothing: when Visor exits, even without closing, so does the hub.
    const orphaned = () => child.kill();

    process.once('exit', orphaned);
    void child.exited.then(() => process.off('exit', orphaned));

    try {
      const token = await readToken(child.stdout, timeout);

      return { hub: { origin: `http://127.0.0.1:${port}`, token }, process: child };
    } catch (error) {
      child.kill('SIGKILL');

      throw timeout.aborted ? new Error('The device hub took too long to start.') : error;
    }
  };

  // A hub that failed to start or exited later is forgotten, so the next view starts another.
  const start = () => {
    const launched = launch();

    const forget = () => {
      if (starting === launched) starting = undefined;
    };

    launched.then(
      ({ process }) =>
        process.exited.then((code) => {
          logger.info('The device hub exited with code {code}', { code });
          forget();
        }),
      forget,
    );

    return launched;
  };

  return {
    ensure: async () => {
      const { hub } = await (starting ??= start());

      // Idle counts from when the hub is up: counted from the ask, a slow start could see it stopped
      // before the caller holds it.
      scheduleStop();

      return hub;
    },
    /** Keeps the hub up until the returned release, as a stream or input session does. */
    hold: () => {
      holds += 1;
      scheduleStop();

      let released = false;

      return () => {
        if (released) return;

        released = true;
        holds -= 1;
        scheduleStop();
      };
    },
    /** The hub if it's already running, for actions that don't need to start it. */
    current: async () => (starting ? (await starting.catch(() => undefined))?.hub : undefined),
    running: () => Boolean(starting),
    stop,
  };
};

export type HubSupervisor = ReturnType<typeof createHubSupervisor>;

/** A request to the hub, with its token, which forwards nothing from the browser's request. */
export const hubFetch = (hub: Hub, path: string, init: RequestInit = {}) =>
  fetch(`${hub.origin}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      Authorization: `Bearer ${hub.token}`,
      // serve-emu refuses writes whose Origin isn't its own.
      Origin: hub.origin,
    },
  });
