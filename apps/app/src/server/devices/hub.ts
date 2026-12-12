import { dirname, join } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { bunExecutable } from '@visor/shared/build/bun-executable.node';
import * as z from 'zod/mini';

import { killWithGrace } from '~/lib/processes/process-termination.server';

const logger = getLogger(['visor', 'devices', 'hub']);

export type Hub = { origin: string; token: string };

const READY_TIMEOUT = 30_000;
const KILL_GRACE = 3000;
const IDLE_STOP = 60_000;

// oxlint-disable-next-line visor/comments -- expo-device-hub prints its port and token in a startup link
// The hub's startup link carries the port it bound and its session token; the token itself never
// reaches a log.
const READY = /\/\/localhost:(\d+)\/\?token=([A-Za-z0-9._~-]+)/;

const hubPackage = () => Bun.resolveSync('expo-device-hub/package.json', import.meta.dir);

const hubCommand = () => [bunExecutable(), join(dirname(hubPackage()), 'dist/server/cli.mjs')];

const HubPackageSchema = z.object({ version: z.string() });

export const hubVersion = async () => {
  try {
    return (
      HubPackageSchema.safeParse(await Bun.file(hubPackage()).json()).data?.version ?? 'unknown'
    );
  } catch {
    return 'not installed';
  }
};

const readReady = async (stdout: ReadableStream<Uint8Array>, signal: AbortSignal) => {
  const reader = stdout.getReader();
  const decoder = new TextDecoder();
  let text = '';

  signal.addEventListener('abort', () => void reader.cancel().catch(() => {}), { once: true });

  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    text += decoder.decode(chunk.value, { stream: true });

    const [, port, token] = READY.exec(text) ?? [];

    if (port && token) {
      void (async () => {
        while (!(await reader.read().catch(() => ({ done: true }))).done) {
          // The hub prints its own diagnostics, which nobody reads; the pipe mustn't fill.
        }
      })();

      return { port: Number(port), token };
    }
  }

  throw new Error('The device hub stopped before it was ready.');
};

type HubOptions = {
  command?: () => string[];
  args: () => string[];
  env: () => Record<string, string>;
  idleStop?: number;
};

type Running = { hub: Hub; process: Bun.Subprocess };

const launchHub = async ({
  command,
  args,
  env,
}: Required<Pick<HubOptions, 'command' | 'args' | 'env'>>): Promise<Running> => {
  const child = Bun.spawn(
    [...command(), '--host', '127.0.0.1', '--port', '0', '--require-token', ...args()],
    { env: env(), stdin: 'ignore', stdout: 'pipe', stderr: 'ignore' },
  );

  const timeout = AbortSignal.timeout(READY_TIMEOUT);
  // The hub outlives nothing: when Visor exits, even without closing, so does the hub.
  const orphaned = () => child.kill();

  process.once('exit', orphaned);
  void child.exited.then(() => process.off('exit', orphaned));

  try {
    const { port, token } = await readReady(child.stdout, timeout);

    return { hub: { origin: `http://127.0.0.1:${port}`, token }, process: child };
  } catch (error) {
    child.kill('SIGKILL');

    throw timeout.aborted ? new Error('The device hub took too long to start.') : error;
  }
};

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

  const start = () => {
    const launched = launchHub({ command, args, env });

    const forget = () => {
      if (starting === launched) {
        starting = undefined;
      }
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
    hold: () => {
      holds += 1;
      scheduleStop();

      let released = false;

      return () => {
        if (released) {
          return;
        }

        released = true;
        holds -= 1;
        scheduleStop();
      };
    },
    current: async () => (starting ? (await starting.catch(() => undefined))?.hub : undefined),
    running: () => Boolean(starting),
    stop,
  };
};

export type HubSupervisor = ReturnType<typeof createHubSupervisor>;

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
