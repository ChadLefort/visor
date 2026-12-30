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

// oxlint-disable-next-line visor/comments -- Bun reruns this for every file it isolates; without `--isolate` it runs once and its timeout holds only for the first file, so pass it

// oxlint-disable-next-line visor/comments -- Bun reads no timeout from bunfig.toml, and a busy parallel run can stretch real streams and child processes well past its 5s default
setDefaultTimeout(30_000);

// oxlint-disable-next-line visor/comments -- `--rerun-each` runs the file again without this preload, so every run makes the whole home again
const home = mkdtempSync(join(tmpdir(), 'visor-test-home-'));
const makeHome = () => refusingTools(home);
const removeHome = () => rmSync(home, { recursive: true, force: true });
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

// oxlint-disable-next-line visor/comments -- Bun never runs an isolated file's `exit` listeners, so a signal has to remove the home here, then end the process its own way
const onSignal = (signal: NodeJS.Signals) => {
  removeHome();

  for (const each of SIGNALS) process.off(each, onSignal);

  process.kill(process.pid, signal);
};

for (const signal of SIGNALS) process.on(signal, onSignal);

beforeAll(makeHome);
afterAll(removeHome);

// oxlint-disable-next-line visor/comments -- here and not in the render fixture, which Bun loads once per process across files, so each test starts from a clean page and stores
afterEach(async () => {
  if (typeof document === 'undefined') return;

  const { resetComponentTest } = await import('../render.fixture');

  resetComponentTest();
});

afterEach(restoreStorage);

setEventSourceOpener((path, init) => new EventSource(path, init));

forgetOwnerEnvironment();

const refusing = makeHome();

// oxlint-disable-next-line visor/comments -- child Bun processes get their own homes but share one transpiler cache, so each doesn't transpile the whole server before it can start
process.env.BUN_RUNTIME_TRANSPILER_CACHE_PATH ??= join(tmpdir(), 'visor-test-transpiler-cache');

Object.assign(process.env, {
  ...testEnvironment(home, refusing),
  PI_CODING_AGENT_DIR: join(home, '.pi/agent'),
  CLAUDE_CONFIG_DIR: join(home, '.claude'),
});

guardIsolation();

// oxlint-disable-next-line visor/comments -- Bun's named imports of node:fs are copies the guard can't reach, so it's mocked in whole
const files = guardFiles(
  { ...(await import('node:fs')) },
  { ...(await import('node:fs/promises')) },
);

await mock.module('node:fs', () => files.fs);
await mock.module('node:fs/promises', () => files.promises);

afterEach(failIfTouched);
afterAll(failIfTouched);

// oxlint-disable-next-line visor/comments -- Bun reads HOME once, as it starts, and `userInfo()` ignores it, so both answer the test home here, not in each of some twenty callers
const os = { ...(await import('node:os')) };

// oxlint-disable-next-line no-restricted-syntax -- this is where the preload swaps the owner's home for the test home
const userInfo = () => ({ ...os.userInfo(), homedir: requireTestHome() });

await mock.module('node:os', () => ({
  ...os,
  homedir: requireTestHome,
  userInfo,
  default: { ...os.default, homedir: requireTestHome, userInfo },
}));
