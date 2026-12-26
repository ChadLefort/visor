import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { constants } from 'node:os';
import { join } from 'node:path';

import {
  bundleLayout,
  daemonArguments,
  DESKTOP_RUNTIME,
  desktopPlatform,
} from '@visor/shared/build/desktop-runtime';

import { freePort } from '../src/lib/ports.server';
import { capture } from '../src/lib/processes/capture';
import { appBundle, bundleEnvironment } from '../src/server/runtime/app-bundle';
import { SYSTEM_PATH } from './identity';

// About a second on a quiet Mac; generous, since it only runs out when the backend never answers.
const DEADLINE_MS = 60_000;
const RETRY_MS = 100;
const STDERR_LIMIT = 64 * 1024;

type Run = ReturnType<typeof capture>;

// Asks until the backend answers, its process ends or the deadline passes; there's no event to
// wait on across processes.
export const firstAnswer = async (url: string, run: Run, deadline: number) => {
  let exited = false;

  const ended = () => {
    exited = true;
  };

  void run.then(ended, ended);

  while (!exited && Date.now() < deadline) {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(Math.max(deadline - Date.now(), 1)),
    }).catch(() => undefined);

    if (response) {
      await response.body?.cancel();

      return response.status;
    }

    await Bun.sleep(RETRY_MS);
  }

  return undefined;
};

const failure = (status: number | undefined, stderr: string) => {
  const reason =
    status === undefined
      ? 'Its backend never answered.'
      : `Its backend answered ${status} for the first page.`;

  const output = stderr.trim().slice(-2000);

  return new Error(
    `The new Visor failed its smoke run, so the installed app was left as it was. ${reason}${output ? `\n${output}` : ''}`,
  );
};

const SIGNALS = ['SIGINT', 'SIGTERM'] as const;

/**
 * The backend runs in its own process group, so an installer stopped by Ctrl-C would leave it
 * running from a bundle the next install deletes. While the smoke run lasts, a signal stops it,
 * removes the throwaway profile and then exits as the signal would have.
 */
export const stopOnSignals = (cleanUp: () => Promise<void>) => {
  let stopping = false;

  const handlers = SIGNALS.map((signal) => {
    const handler = () => {
      if (stopping) return;

      stopping = true;
      void cleanUp().finally(() => process.exit(128 + constants.signals[signal]));
    };

    process.on(signal, handler);

    return () => process.off(signal, handler);
  });

  return () => {
    for (const remove of handlers) remove();
  };
};

const shippedDaemon = async (app: string) => {
  const layout = bundleLayout(desktopPlatform());
  const backend = join(app, layout.backend);

  return (await Bun.file(backend).exists())
    ? backend
    : join(app, layout.app, DESKTOP_RUNTIME.daemon);
};

type Launch = {
  app: string;
  daemon: string;
  scratch: string;
  home: string;
  port: number;
  signal: AbortSignal;
  deadlineMs: number;
};

const launchBackend = ({ app, daemon, scratch, home, port, signal, deadlineMs }: Launch) => {
  const layout = bundleLayout(desktopPlatform());
  const resources = join(app, layout.app);

  return capture(
    [
      join(app, layout.bun),
      ...(daemonArguments(daemon) ?? []),
      DESKTOP_RUNTIME.ownerEnvironmentReady,
      '--root',
      join(scratch, 'profile'),
      '--resources',
      resources,
      '--port',
      String(port),
    ],
    {
      cwd: scratch,
      env: {
        HOME: home,
        TMPDIR: scratch,
        PATH: SYSTEM_PATH,
        ...bundleEnvironment(appBundle(resources)),
      },
      signal,
      timeout: deadlineMs,
      maxBuffer: STDERR_LIMIT,
    },
  );
};

export const smokeTestBackend = async (app: string, deadlineMs = DEADLINE_MS) => {
  // A short path, since the profile's control socket must fit the system's limit.
  const scratch = await realpath(await mkdtemp('/tmp/visor-smoke-'));
  const home = join(scratch, 'home');
  const stop = new AbortController();
  const port = freePort();
  let run: Run | undefined;

  const cleanUp = async () => {
    stop.abort();
    await run?.catch(() => undefined);
    await rm(scratch, { recursive: true, force: true });
  };

  const releaseSignals = stopOnSignals(cleanUp);

  try {
    await mkdir(home, { mode: 0o700 });

    const daemon = await shippedDaemon(app);

    run = launchBackend({ app, daemon, scratch, home, port, signal: stop.signal, deadlineMs });

    const status = await firstAnswer(`http://127.0.0.1:${port}/`, run, Date.now() + deadlineMs);

    stop.abort();

    const { stderr } = await run;

    if (status === undefined || status >= 500) throw failure(status, stderr);

    return { status };
  } finally {
    releaseSignals();
    await cleanUp();
  }
};
