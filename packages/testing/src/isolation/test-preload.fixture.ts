import { afterAll, afterEach, beforeAll, mock, setDefaultTimeout } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { setEventSourceOpener } from '@visor/ui/streams/event-source';

import { restoreStorage } from '../memory-storage.fixture';
import {
  failIfTouched,
  forgetOwnerEnvironment,
  guardFiles,
  guardIsolation,
  refusingTools,
  requireTestHome,
  testEnvironment,
} from './isolation';

// oxlint-disable-next-line visor/comments -- Bun reruns a preload for every file it isolates
// Bun runs this preload again for every file it isolates, as `bun run test` does, so everything here
// is per file. Without `--isolate` it runs once for the whole run and its timeout holds only for the
// first file, so a focused run of several files passes `--isolate`.

// oxlint-disable-next-line visor/comments -- Bun reads no test timeout from bunfig.toml
// Integration tests wait on real stream ticks, session checks and child processes, which a busy
// parallel run can stretch well past Bun's 5s default, so they get room enough that only a
// real failure runs out. Bun reads no timeout from bunfig.toml, so it's set here.
setDefaultTimeout(30_000);

// oxlint-disable-next-line visor/comments -- Bun's --rerun-each skips the preload
// `--rerun-each` runs the file again without this preload, so every run makes the whole home again.
const home = mkdtempSync(join(tmpdir(), 'visor-test-home-'));
const makeHome = () => refusingTools(home);
const removeHome = () => rmSync(home, { recursive: true, force: true });
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

// oxlint-disable-next-line visor/comments -- Bun never runs an isolated file's exit listeners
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

// oxlint-disable-next-line visor/comments -- Bun loads a module once per process, across test files
// A component test file has a DOM of its own. Its tests each start from a clean page and stores, here
// rather than in the render fixture, since one process can run several files with the fixture
// loaded only once.
let resetComponentTest = () => {};

afterEach(() => resetComponentTest());

afterEach(restoreStorage);

setEventSourceOpener((path, init) => new EventSource(path, init));

forgetOwnerEnvironment();

const refusing = makeHome();

// oxlint-disable-next-line visor/comments -- Bun's transpiler cache path comes from the environment
// Child Bun processes get homes of their own too, but share one transpiler cache, so each doesn't
// transpile the whole server again before it can start.
process.env.BUN_RUNTIME_TRANSPILER_CACHE_PATH ??= join(tmpdir(), 'visor-test-transpiler-cache');

Object.assign(process.env, {
  ...testEnvironment(home, refusing),
  PI_CODING_AGENT_DIR: join(home, '.pi/agent'),
  CLAUDE_CONFIG_DIR: join(home, '.claude'),
});

guardIsolation();

// oxlint-disable-next-line visor/comments -- Bun's named imports of node:fs are copies
// Bun's named imports of node:fs are copies the guard can't reach, so it's mocked in whole.
const files = guardFiles(
  { ...(await import('node:fs')) },
  { ...(await import('node:fs/promises')) },
);

await mock.module('node:fs', () => files.fs);
await mock.module('node:fs/promises', () => files.promises);

afterEach(failIfTouched);
afterAll(failIfTouched);

// oxlint-disable-next-line visor/comments -- Bun reads HOME once, as it starts
// Bun reads the home once, as it starts, and ignores HOME changing after. App, CLI and package
// modules, and libraries like Pi, call `homedir()` in some twenty places, so it answers the test
// home here rather than in each, and so does the account `userInfo()` reads, which ignores HOME.
const os = { ...(await import('node:os')) };

// oxlint-disable-next-line no-restricted-syntax -- this is where the preload swaps the owner's home for the test home
const userInfo = () => ({ ...os.userInfo(), homedir: requireTestHome() });

await mock.module('node:os', () => ({
  ...os,
  homedir: requireTestHome,
  userInfo,
  default: { ...os.default, homedir: requireTestHome, userInfo },
}));

// oxlint-disable-next-line visor/comments -- Testing Library adds Bun hooks as it loads
// Testing Library adds hooks of its own as it loads, which Bun refuses from inside a hook, so a DOM
// test that doesn't import it gets the fixture here, as the file starts, and not from the hook above.
// It loads last, so whatever it imports sees the test home and the file guard.
if (typeof document !== 'undefined') ({ resetComponentTest } = await import('../render.fixture'));
