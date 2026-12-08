import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';

import { demoBanner } from '~/demo/arguments';
import { DEMO_NOW } from '~/demo/clock';
import { BACKEND_PORT, DEMO_PORT, freePort } from '~/lib/ports.server';
import { backendEnvironment } from '~/server/local-backend/launch';

import { movePageClock } from './browser';
import { root } from './build';
import { ownChild } from './process';

const RESERVED = new Set([BACKEND_PORT, DEMO_PORT]);

const benchPort = () => {
  const port = freePort();

  if (RESERVED.has(port)) throw new Error(`The system offered no usable port: ${port}.`);

  return port;
};

const STARTUP_MS = 180_000;

// The app's bundles bake in production mode, and the demo runs the server from source, so it's told
// the same at runtime to render with the React build the app ships.
const shippedEnvironment = () => ({
  ...process.env,
  ...backendEnvironment({ username: userInfo().username, home: homedir() }, process.execPath, {}),
  NODE_ENV: 'production',
});

const keepLog = async (
  stream: ReadableStream<Uint8Array>,
  log: string[],
  watch: (line: string) => void,
) => {
  const decoder = new TextDecoder();
  let pending = '';

  for await (const chunk of stream) {
    const lines = (pending + decoder.decode(chunk, { stream: true })).split('\n');

    pending = lines.pop() ?? '';
    log.push(...lines);
    lines.forEach(watch);
  }

  pending += decoder.decode();

  if (pending) {
    log.push(pending);
    watch(pending);
  }
};

type DemoOptions = { iosChats?: boolean; realChat?: string; sealed?: boolean };

const spawnDemo = (port: number, { iosChats, realChat, sealed }: DemoOptions) =>
  Bun.spawn(
    [
      process.execPath,
      '--no-env-file',
      '--preload',
      join(import.meta.dir, 'production-preload.ts'),
      'src/dev-demo.ts',
      '--no-open',
      // Intake polls would resend the dashboard during the idle measurement.
      '--no-jira',
      '--clock',
      DEMO_NOW,
      '--port',
      String(port),
      ...(iosChats ? ['--long-chat', '--heavy-chat', '--shaped-chats'] : []),
      ...(realChat ? ['--real-chat', realChat] : []),
      ...(sealed ? ['--sealed'] : []),
    ],
    { cwd: root, env: shippedEnvironment(), stdout: 'pipe', stderr: 'pipe', detached: true },
  );

// The demo's own resident memory after a full collection, not its Chrome's or the fixture
// site's. `ps` reads less on macOS when the system compresses the demo's idle pages.
const createMemoryProbe = (child: ReturnType<typeof spawnDemo>) => {
  let reportMemory: ((bytes: number) => void) | undefined;

  return {
    onLine: (line: string) => {
      const memory = /^bench memory: (\d+)$/.exec(line);

      if (memory) reportMemory?.(Number(memory[1]));
    },
    rss: async () => {
      const reported = Promise.withResolvers<number>();

      const timer = setTimeout(
        () => reported.reject(new Error("The demo didn't report its memory within 10s.")),
        10_000,
      );

      reportMemory = reported.resolve;
      child.kill('SIGUSR2');

      try {
        return await reported.promise;
      } finally {
        clearTimeout(timer);
        reportMemory = undefined;
      }
    },
  };
};

const waitForStartup = async (started: Promise<void>, exited: Promise<number>) => {
  let timer: Timer | undefined;

  try {
    return await Promise.race([
      started.then(() => 'started' as const),
      exited.then(() => 'exited' as const),
      new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), STARTUP_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};

export const startDemo = async (log: string[], options: DemoOptions = {}) => {
  const port = benchPort();
  const origin = `http://127.0.0.1:${port}`;

  // The demo and the bench's pages run on one clock, from DEMO_NOW as the demo starts, so what's
  // due, the calendar and each "In 10 min" read the same whenever the bench runs.
  movePageClock(Date.parse(DEMO_NOW) - Date.now());

  const child = spawnDemo(port, options);
  const stopChild = ownChild(child);
  const started = Promise.withResolvers<void>();
  const memory = createMemoryProbe(child);

  const watch = (line: string) => {
    if (line === demoBanner(origin)) started.resolve();

    memory.onLine(line);
  };

  const output = Promise.all([
    keepLog(child.stdout, log, watch),
    keepLog(child.stderr, log, watch),
  ]);

  const stop = async () => {
    await stopChild();
    await output;
  };

  const outcome = await waitForStartup(started.promise, child.exited);

  try {
    if (outcome !== 'started' || child.exitCode !== null) {
      throw new Error(`The demo didn't start on ${origin}:\n${log.slice(-40).join('\n')}`);
    }

    return { origin, stop, rss: memory.rss };
  } catch (error) {
    await stop();
    throw error;
  }
};
