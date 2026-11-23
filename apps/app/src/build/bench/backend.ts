import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { DESKTOP_RUNTIME, PROFILE_DATABASE } from '@visor/shared/desktop-runtime';

import { freePort } from '@/lib/ports.server';
import { connectBackend } from '@/server/local-backend/control';

import { BUILD, root } from './build';
import { measured, type Metric } from './metrics';
import { ownChild } from './process';

const RUNS = 7;
const DEADLINE_MS = 60_000;
const POLL_MS = 5;

const DAEMON = join(root, 'src/server/local-backend/daemon.ts');

const answering = async (profile: string, deadline: number) => {
  while (performance.now() < deadline) {
    const canonical = await realpath(profile).catch(() => undefined);

    const backend =
      canonical &&
      (await connectBackend({
        root: canonical,
        database: join(canonical, PROFILE_DATABASE),
      }).catch(() => undefined));

    if (backend) return;

    await Bun.sleep(POLL_MS);
  }

  throw new Error('The backend did not answer in time.');
};

/**
 * One start of the backend daemon on the production build, as the Mac app starts it once its
 * environment is the owner's: the time until its control socket answers, which is when the app
 * opens its window, and then the window's first page.
 */
const start = async (scratch: string, port: number) => {
  const home = join(scratch, 'home');
  // The home's own profile, as the app's is: only that one starts the control socket it waits on.
  const profile = join(home, '.config/visor');
  const started = performance.now();

  const child = Bun.spawn(
    [
      process.execPath,
      '--no-env-file',
      DAEMON,
      DESKTOP_RUNTIME.ownerEnvironmentReady,
      '--root',
      profile,
      '--resources',
      BUILD,
      // A one-off port, which also keeps the daemon from touching the owner's login agent.
      '--port',
      String(port),
    ],
    {
      cwd: scratch,
      env: { HOME: home, TMPDIR: scratch, PATH: '/usr/bin:/bin', NO_COLOR: '1' },
      stdout: 'ignore',
      stderr: 'ignore',
      detached: true,
    },
  );

  const stop = ownChild(child);

  try {
    await answering(profile, started + DEADLINE_MS);

    const answered = performance.now() - started;
    const asked = performance.now();
    const page = await fetch(`http://127.0.0.1:${port}/`);

    await page.text();

    if (!page.ok) throw new Error(`The backend's first page answered ${page.status}.`);

    return { answered, page: performance.now() - asked };
  } finally {
    await stop();
  }
};

type Start = Awaited<ReturnType<typeof start>>;

const fastest = (starts: Start[], key: keyof Start) => Math.min(...starts.map((each) => each[key]));

/**
 * Starts in a throwaway home, which a first start creates its profile in, as a new install does,
 * and each start after it opens, as every later launch does.
 */
const startsInNewHome = async (port: number, later: number) => {
  // A short path, since the profile's control socket must fit the system's limit.
  const scratch = await realpath(await mkdtemp('/tmp/visor-bench-backend-'));

  try {
    await mkdir(join(scratch, 'home'), { mode: 0o700 });

    const starts: Start[] = [];

    for (let run = 0; run <= later; run += 1) starts.push(await start(scratch, port));

    return starts;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
};

/**
 * The backend's cold start: first starts, each in a new home, and later starts in one of them. The
 * fastest of each is the start, since other work on the machine, like files not read since the
 * build, only ever slows one.
 */
export const measureBackend = async (): Promise<Metric[]> => {
  const port = freePort();
  const first: Start[] = [];

  for (let run = 1; run < RUNS; run += 1) first.push(...(await startsInNewHome(port, 0)));

  const [newProfile, ...later] = await startsInNewHome(port, RUNS);

  return [
    measured('backend', 'backend: first start', fastest([...first, newProfile], 'answered')),
    measured('backend', 'backend: start', fastest(later, 'answered')),
    measured('backend', 'backend: first page', fastest(later, 'page')),
  ];
};
