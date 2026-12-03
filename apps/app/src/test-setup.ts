import { afterAll, afterEach, beforeAll, mock, setDefaultTimeout } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  failIfTouched,
  forgetOwnerEnvironment,
  guardFiles,
  guardIsolation,
  refusingTools,
  requireTestHome,
  testEnvironment,
} from '@visor/testing/isolation/isolation';
import { restoreStorage } from '@visor/testing/memory-storage.fixture';

import { configureLogging } from './server/logging/logging';

// Bun runs this preload again for every file it isolates, as `bun run test` does, so everything here
// is per file. Without `--isolate` it runs once for the whole run and its timeout holds only for the
// first file, so a focused run of several files passes `--isolate`.

// Integration tests wait on real stream ticks, session checks and child processes, which a busy
// parallel run can stretch well past Bun's 5s default, so they get room enough that only a
// real failure runs out. Bun reads no timeout from bunfig.toml, so it's set here.
setDefaultTimeout(30_000);

// oxlint-disable-next-line visor/comments
// Tests never see the owner's real home, Pi credentials or Git identity. Each file gets a home that
// goes after it. `--rerun-each` runs the file again without this preload, so every run makes the
// whole home again: an empty directory with the refusing stand-ins below.
const home = mkdtempSync(join(tmpdir(), 'visor-test-home-'));
const makeHome = () => refusingTools(home);
const removeHome = () => rmSync(home, { recursive: true, force: true });
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

// Stopped by a signal, the process still takes its home with it, then goes the way the signal says.
// An isolated file's `exit` listeners never run, so a signal is the only other way out.
const onSignal = (signal: NodeJS.Signals) => {
  removeHome();

  for (const each of SIGNALS) process.off(each, onSignal);

  process.kill(process.pid, signal);
};

for (const signal of SIGNALS) process.on(signal, onSignal);

beforeAll(makeHome);
afterAll(removeHome);

// A component test file has a DOM of its own. Its tests each start from a clean page and stores, here
// rather than in the render fixture, since one process can run several files with the fixture
// loaded only once.
afterEach(async () => {
  if (typeof document === 'undefined') return;

  const { resetComponentTest } = await import('@visor/testing/render.fixture');

  resetComponentTest();
});

afterEach(restoreStorage);

forgetOwnerEnvironment();

const refusing = makeHome();

// Child Bun processes get homes of their own too, but share one transpiler cache, so each doesn't
// transpile the whole server again before it can start.
process.env.BUN_RUNTIME_TRANSPILER_CACHE_PATH ??= join(tmpdir(), 'visor-test-transpiler-cache');

Object.assign(process.env, {
  ...testEnvironment(home, refusing),
  PI_CODING_AGENT_DIR: join(home, '.pi/agent'),
  CLAUDE_CONFIG_DIR: join(home, '.claude'),
});

guardIsolation();

// Bun's named imports of node:fs are copies the guard can't reach, so it's mocked in whole.
const files = guardFiles(
  { ...(await import('node:fs')) },
  { ...(await import('node:fs/promises')) },
);

await mock.module('node:fs', () => files.fs);
await mock.module('node:fs/promises', () => files.promises);

afterEach(failIfTouched);
afterAll(failIfTouched);

await configureLogging();

// Bun reads the home once, as it starts, and ignores HOME changing after. App, CLI and package
// modules, and libraries like Pi, call `homedir()` in some twenty places, so it answers the test
// home here rather than in each, and so does the account `userInfo()` reads, which ignores HOME.
const os = { ...(await import('node:os')) };

const userInfo = () => ({ ...os.userInfo(), homedir: requireTestHome() });

await mock.module('node:os', () => ({
  ...os,
  homedir: requireTestHome,
  userInfo,
  default: { ...os.default, homedir: requireTestHome, userInfo },
}));
